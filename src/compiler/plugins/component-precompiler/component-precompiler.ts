import fs from 'node:fs';
import path from 'node:path';
import type { OnLoadArgs, OnLoadResult, Plugin } from '../../bundler.js';
import ts from 'typescript';
import type { BuildContext } from '../../types.js';
import {
  sourceCache,
  logger,
  PLUGIN_NAME,
  FN,
  createLoaderResult,
  extendsComponentQuick,
  createBuildContext,
  refreshBuildContext,
  applyEdits,
  findComponentDeclarations,
} from '../../utils/index.js';
import { createComponentResolver, type ComponentResolver } from '../../utils/component-resolver.js';
import { transformDefineComponentSource } from '../reactive-binding-compiler/index.js';
import type { CompileOptions } from '../reactive-binding-compiler/index.js';
import type { TemplateNames } from '../reactive-binding-compiler/types.js';
import {
  compileCssTemplate,
  declaresOwnCssTag,
  isCssTaggedTemplate,
  KEYFRAME_SCOPING,
} from '../minification/css-transform.js';
import {
  ErrorCode,
  REPORT_IT,
  TemplateError,
  createDiagnostic,
  displayPath,
  snippet,
  toBuildMessage,
} from '../../errors.js';
import {
  hotModuleKey,
  hotRegistration,
  keepModuleSignals,
  keyGlobalStyles,
  lazyImports,
  packageImports,
  pageLazyImports,
  recordHotModule,
  trackHotInput,
} from './hot-modules.js';
import { createModuleResolver, type ModuleResolver } from '../../utils/module-graph.js';
import type { SourceEdit } from '../../utils/source-editor.js';
import { MAY_HOLD_COMPUTED, asyncComputedEdits } from '../async-computed/async-computed.js';
import { MAY_HOLD_OPTIMISTIC, optimisticEdits } from '../async-computed/optimistic.js';
import { INTERNAL_RUNTIME_SPECIFIER, RUNTIME_HELPER } from '../../../contracts/index.js';

const NAME = PLUGIN_NAME.COMPONENT;

/** The start of an element with a `-` in its name, as a component's selector of two words has it */
const TAG_WITH_HYPHEN = /<([a-z][a-z0-9]*-[a-z0-9-]*)(?=[\s>/])/g;

/** A module that exports a fragment, `export const Name = html\`…\``, is compiled even without a component */
const EXPORTED_FRAGMENT = /\bexport\s+const\s+[\w$]+\s*=\s*html`/;

/**
 * @param ctx - the build's shared context
 * @param mode - `hotUpdate` for the build of one module that `thane dev` sends to the page; `packages` receives
 *   the bindings it reads of each package (packageImports), and `lazy` the keys of the project modules it
 *   imports with `import()` (pageLazyImports)
 */
export const ComponentPrecompilerPlugin = (
  ctx?: BuildContext,
  mode: {
    hotUpdate?: boolean;
    packages?: Map<string, Map<string, Set<string>>>;
    lazy?: Map<string, string[]>;
  } = {},
): Plugin => ({
  name: NAME,
  setup(build) {
    // Which components each file can call; made anew for every build, so it sees the current sources
    let resolver: ComponentResolver | null = null;

    // Read per file: a production build plans its selector renames in onStart, before any load
    const compileOptions = (): CompileOptions => ({
      minify: ctx?.minify,
      selectorMap: ctx?.selectorMap,
      lists: ctx?.lists,
      types: ctx?.types,
    });
    let scanned = false;

    // The component that declares each selector in this build. Two components with one selector would share
    // their host class, its styles and its hot swaps: the build fails (THANE013).
    let selectorOwners = new Map<string, { name: string; file: string }>();
    const checkSharedSelectors = (sourceFile: ts.SourceFile, file: string): void => {
      for (const { name, selector, call } of findComponentDeclarations(sourceFile)) {
        const owner = selectorOwners.get(selector);
        if (!owner) selectorOwners.set(selector, { name, file });
        if (!owner || (owner.name === name && owner.file === file)) continue;
        throw new TemplateError(
          ErrorCode.SHARED_SELECTOR,
          `\`${name}\` has the selector \`${selector}\`, and so does \`${owner.name}\` in ${displayPath(owner.file)}: they would share a host class and its styles.`,
          'Give one of them another name.',
        )
          .at(call.getStart(sourceFile))
          .locatedIn(file, sourceFile);
      }
    };

    // A component placed by its selector, as Angular and web components have it: `<todo-item></todo-item>` is an
    // element of that name and nothing in it (THANE009)
    let placed = new Map<string, string>();
    const checkPlacedByTag = (sourceFile: ts.SourceFile, file: string): void => {
      const visit = (node: ts.Node): void => {
        if (ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && node.tag.text === FN.HTML) {
          const { template } = node;
          const texts = ts.isTemplateExpression(template)
            ? [template.head, ...template.templateSpans.map((span) => span.literal)]
            : [template];
          for (const text of texts) {
            const start = text.getStart(sourceFile);
            for (const match of sourceFile.text.slice(start, text.end).matchAll(TAG_WITH_HYPHEN)) {
              const name = placed.get(match[1]!);
              if (!name) continue;
              throw new TemplateError(
                ErrorCode.TEMPLATE_STRUCTURE,
                `\`<${snippet(match[1]!, 30)}>\` is the element of the component \`${snippet(name, 30)}\`, and written as a tag it stays empty: no component is mounted.`,
                `Place the component with a call in the content: \`\${${snippet(name, 30)}({ … })}\`, with its props in the object.`,
              )
                .at(start + match.index)
                .locatedIn(file, sourceFile);
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sourceFile);
    };

    // `thane dev`: each build resolves the modules' imports afresh, so that a file added meanwhile is found
    let resolveImport: ModuleResolver | undefined;
    build.onStart(async () => {
      selectorOwners = new Map();
      if (!mode.hotUpdate) ctx?.hot?.changed.clear();
      if (ctx?.hot) resolveImport = createModuleResolver(ctx.projectRoot);
      // A rebuild in watch mode scans again, so that a component file added meanwhile is found
      if (ctx && scanned) await refreshBuildContext(ctx);
      scanned = true;
      const buildContext = ctx ?? (await createBuildContext());
      resolver = createComponentResolver(buildContext.projectRoot, buildContext.components);
      placed = new Map(buildContext.components.map(({ selector, name }) => [selector, name]));
      if (buildContext.components.length > 0 && !mode.hotUpdate) {
        logger.info(NAME, `Found ${buildContext.components.length} component(s)`);
      }
    });

    // ── Mount-call optimiser (a component → mountComponent) ────────────────
    // Rewrites `import { mount } from 'thane'` + `mount(X)` or `mount(X, { target?: T, props?: P })`, where X
    // is a component the file can name, into `import { mountComponent } from 'thane/runtime'` +
    // `mountComponent(X, T, P)`, so the generic mount() wrapper, _routerMount hook, and __setRouterMount
    // are all tree-shaken away for apps without routes.
    const rewriteMountToMountComponent = (
      source: string,
      sf: ts.SourceFile,
      components: ReadonlyMap<string, unknown>,
    ): string | null => {
      // 1. Only thane's `mount`, imported under its own name, and only when it is called once: the
      //    rewrite takes `mount` out of the import, so a second call, or a local function of that
      //    name, would be left without a definition
      const mountImport = sf.statements.find(
        (s): s is ts.ImportDeclaration =>
          ts.isImportDeclaration(s) &&
          ts.isStringLiteral(s.moduleSpecifier) &&
          s.moduleSpecifier.text === 'thane' &&
          !s.importClause?.phaseModifier &&
          !s.importClause?.name &&
          !!s.importClause?.namedBindings &&
          ts.isNamedImports(s.importClause.namedBindings) &&
          s.importClause.namedBindings.elements.some(
            (e) => !e.isTypeOnly && !e.propertyName && e.name.text === 'mount',
          ),
      );
      const mountCalls: ts.CallExpression[] = [];
      // Any other reference (`const m = mount`, `export { mount }`) still needs the import
      let otherReferences = 0;
      const findMount = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'mount') {
          mountCalls.push(node);
          node.arguments.forEach(findMount);
          return;
        }
        if (ts.isIdentifier(node) && node.text === 'mount' && !ts.isImportSpecifier(node.parent)) {
          const parent = node.parent;
          const isPropertyName =
            (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
            (ts.isPropertyAssignment(parent) && parent.name === node);
          if (!isPropertyName) otherReferences++;
        }
        ts.forEachChild(node, findMount);
      };
      findMount(sf);

      const mc = mountCalls[0];
      const [componentArg, optionsArg, ...extra] = mc?.arguments ?? [];
      if (
        !mountImport ||
        mountCalls.length !== 1 ||
        otherReferences > 0 ||
        !mc ||
        extra.length > 0 ||
        !componentArg ||
        !ts.isIdentifier(componentArg) ||
        // Routes, or anything else that is not a component of the file, go through mount()
        !components.has(componentArg.text) ||
        (optionsArg && !ts.isObjectLiteralExpression(optionsArg))
      ) {
        return null;
      }

      // 2. The target and props of the options (any other option, such as routes, keeps mount())
      const componentText = componentArg.text;
      let targetText: string | null = null;
      let propsText: string | null = null;
      for (const prop of optionsArg && ts.isObjectLiteralExpression(optionsArg) ? optionsArg.properties : []) {
        const name = prop.name && ts.isIdentifier(prop.name) ? prop.name.text : undefined;
        const valueText = ts.isPropertyAssignment(prop)
          ? prop.initializer.getText(sf)
          : ts.isShorthandPropertyAssignment(prop)
            ? prop.name.text
            : undefined;
        if (name === 'target' && valueText) targetText = valueText;
        else if (name === 'props' && valueText) propsText = valueText;
        else return null;
      }

      // 3. Build the mountComponent(...) call arguments
      const args: string[] = [componentText];
      if (targetText || propsText) {
        args.push(targetText ?? 'document.body');
      }
      if (propsText) {
        args.push(propsText);
      }

      // 4. Replace the mount call, and fix the import: `mount` leaves it, and mountComponent comes
      //    from the compiler's entry, with the other helpers compiled code calls
      const rest = (mountImport.importClause!.namedBindings as ts.NamedImports).elements
        .map((e) => e.getText(sf))
        .filter((s) => s !== 'mount');
      const runtimeImport = `import { ${RUNTIME_HELPER.MOUNT_COMPONENT} } from '${INTERNAL_RUNTIME_SPECIFIER}'`;
      return applyEdits(source, [
        {
          start: mountImport.getStart(sf),
          end: mountImport.moduleSpecifier.getEnd(),
          replacement:
            rest.length > 0 ? `import { ${rest.join(', ')} } from 'thane';\n${runtimeImport}` : runtimeImport,
        },
        {
          start: mc.getStart(sf),
          end: mc.getEnd(),
          replacement: `${RUNTIME_HELPER.MOUNT_COMPONENT}(${args.join(', ')})`,
        },
      ]);
    };

    /**
     * Replace tagged templates with plain ones using the AST: html`...` loses its tag, and
     * css`...` is compiled (its tag goes, and a production build minifies the stylesheet).
     * `parsed` is the code's parse, when there is one.
     */
    const stripTemplateTags = (
      code: string,
      filePath: string,
      options: CompileOptions,
      parsed?: ts.SourceFile,
    ): string => {
      const sf = parsed ?? ts.createSourceFile(filePath, code, ts.ScriptTarget.Latest, true);
      // Collect positions to strip in reverse order (end → start)
      const edits: { start: number; end: number; replacement: string }[] = [];
      const ownCssTag = declaresOwnCssTag(sf);
      const walk = (node: ts.Node) => {
        if (!ownCssTag && isCssTaggedTemplate(node)) {
          edits.push({
            start: node.getStart(sf),
            end: node.getEnd(),
            replacement: compileCssTemplate(node, sf, options),
          });
          return; // nested css templates are compiled along with this one
        }
        if (ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && node.tag.text === 'html') {
          // Remove the tag identifier — keep only the template literal
          edits.push({ start: node.tag.getStart(sf), end: node.template.getStart(sf), replacement: '' });
        }
        ts.forEachChild(node, walk);
      };
      walk(sf);
      // Apply in reverse to preserve positions
      let result = code;
      for (let i = edits.length - 1; i >= 0; i--) {
        const edit = edits[i]!;
        result = result.substring(0, edit.start) + edit.replacement + result.substring(edit.end);
      }
      return result;
    };

    /**
     * Apply reactive binding transformation, strip template tags, and produce loader result. `names` are the
     * components the file can call and the fragments it imports, which the binding compiler mounts where its
     * templates use them; `parsed` is the file's one parse. `asyncEdits` are the edits of the file's async
     * computeds, on that parse, and `withAsync` the source with them applied: the binding compiler applies
     * them with its own, and a file it leaves alone is compiled from the second.
     */
    const buildTransformedResult = (
      source: string,
      filePath: string,
      names: TemplateNames,
      parsed: ts.SourceFile,
      asyncEdits: readonly SourceEdit[],
      withAsync: string,
    ): { contents: string; loader: 'ts' } => {
      let keyframes = false;
      const options = {
        ...compileOptions(),
        onKeyframes: () => (keyframes = true),
        // `thane dev`: the components' signals keep their values through hot updates
        hotModule: ctx?.hot ? hotModuleKey(filePath, ctx.projectRoot) : undefined,
        edits: asyncEdits,
      };
      // The binding compiler strips the templates' tags along with its other edits
      const transformed =
        extendsComponentQuick(source) || EXPORTED_FRAGMENT.test(source)
          ? transformDefineComponentSource(source, filePath, names, options, parsed)
          : null;
      // Binding code that repeats a template expression as written (a when() used as text) can hold a
      // tag of its own, which only a parse of the compiled code finds
      const result =
        transformed === null
          ? stripTemplateTags(withAsync, filePath, options, withAsync === source ? parsed : undefined)
          : transformed.includes(FN.HTML + '`')
            ? stripTemplateTags(transformed, filePath, options)
            : transformed;
      // Before the module's own statements, as the styles switch is: a `mount()` of the file comes after it
      return createLoaderResult(keyframes ? KEYFRAME_SCOPING + result : result);
    };

    /** css`` templates compiled, and keyframe scoping added when one of them defines keyframes */
    const compileCssOnly = (code: string, filePath: string, parsed?: ts.SourceFile): string => {
      let keyframes = false;
      const options = { ...compileOptions(), onKeyframes: () => (keyframes = true) };
      const result = stripTemplateTags(code, filePath, options, parsed);
      return keyframes ? KEYFRAME_SCOPING + result : result;
    };

    const load = async (args: OnLoadArgs): Promise<OnLoadResult | undefined> => {
      try {
        if (args.path.includes('node_modules')) {
          return undefined;
        }

        // The file as read and parsed once for the build (the scan and the linter read the same)
        const cached = await sourceCache.get(args.path);
        const written = cached?.source ?? (await fs.promises.readFile(args.path, 'utf8'));
        const parseWritten = (): ts.SourceFile => cached?.sourceFile ?? sourceCache.parse(args.path, written);

        // ── Async computeds and optimistic values ──
        // `computed(async …)` → the runtime's async computed, and `user.optimistic(next)` in an action's function
        // → a call of that action call's own, as edits on the file's parse. The binding compiler applies them
        // with its own (it asks the type check by positions of the file as written); every other path compiles
        // `source`, the file with them applied.
        const asyncEdits = [
          ...(MAY_HOLD_COMPUTED.test(written) ? asyncComputedEdits(parseWritten(), args.path, ctx?.types) : []),
          ...(MAY_HOLD_OPTIMISTIC.test(written) ? optimisticEdits(parseWritten(), args.path, ctx?.types) : []),
        ];
        const source = asyncEdits.length > 0 ? applyEdits(written, asyncEdits) : written;
        let parsed: ts.SourceFile | undefined;
        const parse = (): ts.SourceFile =>
          source === written ? parseWritten() : (parsed ??= sourceCache.parse(args.path, source));

        // ── Mount-call optimiser ──
        // A component's mount, mount(X) → mountComponent(X), so the generic mount() wrapper + router hook
        // are tree-shaken away entirely.
        if (!ctx?.prerender && source.includes('mount(') && !source.includes(FN.HTML + '`')) {
          const sf = parse();
          const components = resolver ? await resolver.componentsInScope(sf) : new Map();
          const rewritten = rewriteMountToMountComponent(source, sf, components);
          if (rewritten) {
            logger.info(NAME, `Optimised mount() → mountComponent() in ${args.path}`);
            return createLoaderResult(source.includes(FN.CSS + '`') ? compileCssOnly(rewritten, args.path) : rewritten);
          }
        }

        if (!source.includes(FN.HTML + '`')) {
          // A module with only css`` templates (shared styles) still needs them compiled:
          // the tag is a compile-time marker and does not exist at runtime.
          if (source.includes(FN.CSS + '`')) {
            return createLoaderResult(compileCssOnly(source, args.path, parse()));
          }
          return source === written ? undefined : createLoaderResult(source);
        }

        // The components this file declares or imports, and the fragments it imports: the binding compiler
        // mounts each where a template calls or uses it
        const sourceFile = parseWritten();
        checkSharedSelectors(sourceFile, args.path);
        checkPlacedByTag(sourceFile, args.path);
        const components = resolver ? await resolver.componentsInScope(sourceFile) : new Map();
        const fragments = resolver ? await resolver.fragmentsInScope(sourceFile) : new Map();
        return buildTransformedResult(written, args.path, { components, fragments }, sourceFile, asyncEdits, source);
      } catch (error) {
        // A template error says what to write instead; anything else is a fault of the compiler's own
        const diagnostics =
          error instanceof TemplateError
            ? error.all().map((one) => one.toDiagnostic(args.path))
            : [
                createDiagnostic(
                  'error',
                  ErrorCode.PLUGIN_ERROR,
                  `The compiler failed on this file: ${snippet(error instanceof Error ? error.message : String(error), 110)}`,
                  REPORT_IT,
                  { file: args.path, line: 0, column: 0 },
                ),
              ];
        logger.diagnostics(diagnostics);
        // A component the compiler cannot process must fail the build rather than ship uncompiled. A check
        // builds nothing, and reads the file as it is written for the files it imports
        return ctx?.keepGoing ? undefined : { errors: diagnostics.map(toBuildMessage) };
      }
    };

    build.onLoad({ filter: /\.ts$/ }, async (args) => {
      const result = await load(args);
      // `thane dev`: every project module registers itself in the page, for hot updates to import, and
      // the build records whether it changed, what it imports, and whether the page can swap it (see
      // hot-modules.ts). A module the compiler leaves as it is keeps its signals through hot updates, as a
      // component file does, and the global stylesheets a module registers are its own to replace.
      const hot = ctx?.hot;
      if (!hot || args.path.includes('node_modules') || result?.errors) return result;
      const cached = await sourceCache.get(args.path);
      if (!cached) return result;
      const key = hotModuleKey(args.path, ctx.projectRoot);
      const compiled = typeof result?.contents === 'string' ? result.contents : undefined;
      // A file with templates keeps its signals in its compiled code. Any other module's are wrapped here: in
      // its source, or in what the compiler made of it (a `css` template, a `mount()` call)
      const kept =
        compiled === undefined
          ? keepModuleSignals(cached.source, cached.sourceFile, key)
          : cached.source.includes(FN.HTML + '`')
            ? compiled
            : keepModuleSignals(compiled, sourceCache.parse(args.path, compiled), key);
      const code = keyGlobalStyles(kept, key);
      if (mode.hotUpdate) {
        // Its `import()` of a project module is asked of the page, which has the module or the import of it
        const asked = resolveImport
          ? pageLazyImports(code, args.path, resolveImport, ctx.projectRoot)
          : { code, keys: [] };
        mode.packages?.set(path.resolve(args.path), packageImports(cached.sourceFile, code));
        mode.lazy?.set(path.resolve(args.path), asked.keys);
        return asked.code === cached.source ? result : createLoaderResult(asked.code);
      }
      trackHotInput(hot, args.path, cached.source);
      if (resolveImport) recordHotModule(hot, args.path, cached.sourceFile, resolveImport);
      const lazy = resolveImport ? lazyImports(cached.sourceFile, args.path, resolveImport, ctx.projectRoot) : [];
      return createLoaderResult(hotRegistration(args.path, code, cached.sourceFile, ctx.projectRoot, lazy));
    });
  },
});
