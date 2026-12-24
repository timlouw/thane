/** Reactive binding compiler: a component file, transformed. */

import * as ts from 'typescript/ast';
import { parse } from '../../typescript.js';
import type { ImportInfo } from '../../types.js';
import {
  BIND_FN,
  FN,
  applyEdits,
  constSignalDeclarations,
  findComponentDeclarations,
  findExportedFragments,
  findSignalInitializers,
  hotSignalEdits,
  isHtmlTemplate,
  sourceCache,
  writtenSelector,
  type ComponentDeclaration,
  type FragmentDeclaration,
} from '../../utils/index.js';
import { getSetupFunction } from '../../utils/ast-utils.js';
import {
  PROPS,
  foreignByName,
  foreignElement,
  initialValueMarkup,
  setTemplateScope,
} from '../../utils/html-parser/index.js';
import { TemplateError } from '../../errors.js';
import { compileCssTemplate, declaresOwnCssTag, isCssTaggedTemplate } from '../minification/css-transform.js';
import { checkBindingNames } from './binding-names.js';
import { placeChildHosts } from './child-hosts.js';
import { childProps, throughRows } from './child-props.js';
import { generateInitBindingsFunction, generateStaticTemplate, generateUpdatedImport } from './codegen.js';
import { isRow, templatesOf, type PlacedTemplate } from './directive-tree.js';
import { signalsHeldAtBind } from './held-signals.js';
import { asWritten, plainTemplates } from './plain-code.js';
import { refInRow } from './repeat-analysis.js';
import { createsOwned, deadProperties, featuresOf, returnOf, slotPropsOf } from './setup.js';
import { processTemplate } from './template-processing.js';
import { templateScopeOf, type ComponentScope, type TypesOfFile } from './template-scope.js';
import { templateSource } from './template-source.js';
import { anchorMark } from './template-utils.js';
import type {
  ChildCall,
  ChildMount,
  CompileOptions,
  FileCompilation,
  FirstValues,
  TemplateNames,
  TemplatePart,
} from './types.js';

/** The order a compiled component imports runtime helpers in; a helper not listed here goes last. */
const HELPER_IMPORT_ORDER: readonly string[] = [
  BIND_FN.REGISTER_COMPONENT,
  BIND_FN.REGISTER_COMPONENT_LEAN,
  BIND_FN.IF,
  BIND_FN.IF_EXPR,
  BIND_FN.KEYED_RECONCILER,
  BIND_FN.SIGNAL,
  BIND_FN.ENABLE_STYLES,
  BIND_FN.DESTROY_CHILD,
  BIND_FN.ROW_CHILD,
];
const importRank = (helper: string): number => {
  const rank = HELPER_IMPORT_ORDER.indexOf(helper);
  return rank === -1 ? HELPER_IMPORT_ORDER.length : rank;
};

/**
 * The import declaration that imports `defineComponent` or `definePage`, or else `html` (a module of fragments
 * only): the compiler's helpers are imported next to it.
 */
export const findServicesImport = (sourceFile: ts.SourceFile): ImportInfo | null =>
  importOf(sourceFile, FN.DEFINE_COMPONENT) ?? importOf(sourceFile, FN.DEFINE_PAGE) ?? importOf(sourceFile, FN.HTML);

const importOf = (sourceFile: ts.SourceFile, name: string): ImportInfo | null => {
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
    const namedBindings = statement.importClause?.namedBindings;
    if (!namedBindings || !ts.isNamedImports(namedBindings)) continue;
    if (!namedBindings.elements.some((element) => element.name.text === name)) continue;
    // Each name as written, so that a type-only one (`type Fragment`) stays type-only
    const namedImports = namedBindings.elements.map((element) => element.getText(sourceFile));

    const fullText = statement.moduleSpecifier.getFullText(sourceFile);
    return {
      namedImports,
      moduleSpecifier: statement.moduleSpecifier.text,
      start: statement.getStart(sourceFile),
      end: statement.getEnd(),
      quoteChar: fullText.includes("'") ? "'" : '"',
    };
  }
  return null;
};

/** The type check's answers for one file, or undefined when the build has none, or its check did not read the file */
const typesOf = (options: CompileOptions, filePath: string): TypesOfFile | undefined => {
  const types = options.types;
  return types?.has(filePath)
    ? {
        kindAt: (start, end, members) => types.kindAt(filePath, start, end, members),
        runsGetter: (start, end, members) => types.runsGetter(filePath, start, end, members),
      }
    : undefined;
};

/**
 * Puts a development build's check of the names that a template of `owner` calls as signals without the type check's
 * word (a project without a tsconfig.json, a name typed `any`) before its bindings: one that has no `subscribe` as the
 * template is bound is not a signal, and its binding could not follow it. A name without a value passes: a branch that
 * reads it is not rendered. A production build drops the lines.
 */
const checkUnsure = (compiled: CompiledTemplate, { unsure }: ComponentScope, owner: string): void => {
  const checks = [...unsure].map((name) => {
    const message =
      `[thane] \`${name}()\` in \`${owner}\`'s template is not a signal, so its binding cannot follow it. ` +
      `Give \`${name}\` a type the build can read, or write \`computed(() => ${name}())\` and call that.`;
    return (
      `if ((typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) && ${name} != null && typeof ${name}.subscribe !== 'function') ` +
      `throw new Error(${JSON.stringify(message)});\n    `
    );
  });
  compiled.bindings = checks.join('') + compiled.bindings;
};

/**
 * Transform a defineComponent source file: compile its stylesheets, and each of its components'
 * templates and binding code. The file is parsed once, and every change is an edit positioned on
 * that parse, applied in one pass: a component's static templates before its statement, `__b` into
 * its return object, the registration name (and a derived selector) at its call, its template
 * (`__tpl`, `__tpl1`…) as the call's last argument.
 */
export const transformDefineComponentSource = (
  source: string,
  filePath: string,
  names?: TemplateNames,
  options: CompileOptions = {},
  parsed?: ts.SourceFile,
): string | null => {
  const file = parsed?.text === source ? parsed : sourceCache.parse(filePath, source);
  const plain = plainTemplates(file);
  try {
    const compiled = transformComponent(plain === source ? file : parse(filePath, plain), names, options);
    return compiled === null ? null : asWritten(compiled);
  } catch (error) {
    if (!(error instanceof TemplateError)) throw error;
    throw TemplateError.together(
      error.all().map((one) => {
        // An error of the whole component (a name it reads) is located where that text is first written
        if (one.position === undefined && one.near && plain.includes(one.near)) one.at(plain.indexOf(one.near));
        const written = new TemplateError(one.code, asWritten(one.problem), asWritten(one.fix), one.near);
        if (one.position !== undefined) written.at(one.position);
        return written.locatedIn(filePath, file);
      }),
    );
  } finally {
    // A component's scope is its own alone
    setTemplateScope(undefined);
  }
};

/** What compiling one component contributes to its file */
interface CompiledComponent {
  statement: ts.VariableStatement;
  /** The static templates it declares, before its statement (they have no closure dependencies) */
  declarations: string;
  /** The runtime helpers it calls */
  helpers: Set<string>;
}

/**
 * Transform a component source file: compile each component's templates, generate its binding code and
 * turn its call into the registration call, compile each exported fragment into its value, and compile the
 * file's stylesheets. The file is parsed once, and every change is an edit positioned on that parse,
 * applied in one pass.
 */
const transformComponent = (
  sourceFile: ts.SourceFile,
  names: TemplateNames | undefined,
  options: CompileOptions,
): string | null => {
  const { fileName: filePath, text: source } = sourceFile;
  const components = findComponentDeclarations(sourceFile);
  const fragments = findExportedFragments(sourceFile);
  if (components.length === 0 && fragments.length === 0) return null;

  const file: FileCompilation = {
    filePath,
    source,
    sourceFile,
    edits: [],
    // A production build renames selectors
    emit: {
      selector: (name) => options.selectorMap?.get(name) ?? name,
      lists: options.lists,
    },
    options,
    // Without the build's names (a test), the file's own components
    names: names ?? { components: new Map(components.map((c) => [c.name, c])), fragments: new Map() },
    mountCount: 0,
    moduleSignals: findSignalInitializers(sourceFile.statements),
    ids: { next: 0 },
    errors: [],
  };
  const { edits, errors } = file;

  // Strip css tags. The text is known to be a stylesheet here, so this is where it is
  // minified and where class selectors that address a renamed component host are renamed.
  const ownCssTag = declaresOwnCssTag(sourceFile);
  const visitCss = (node: ts.Node) => {
    // A template's expressions go into the binding code, as they are written
    if (isHtmlTemplate(node)) return;
    if (!ownCssTag && isCssTaggedTemplate(node)) {
      edits.push({
        start: node.getStart(sourceFile),
        end: node.getEnd(),
        replacement: compileCssTemplate(node, sourceFile, options),
      });
      return; // a css template nested in a substitution is compiled along with this one
    }
    node.forEachChild(visitCss);
  };
  visitCss(sourceFile);

  // Each component on its own (the first keeps the name `__tpl` for its template), then each exported fragment
  const compileEach = <T>(declared: readonly T[], compile: (one: T, index: number) => CompiledComponent) =>
    declared.flatMap((one, index) => {
      try {
        return [compile(one, index)];
      } catch (error) {
        if (error instanceof TemplateError) errors.push(...error.all());
        // What a mistake that is said already leads to is no fault of the compiler's
        else if (errors.length === 0) throw error;
        return [];
      }
    });
  const compiled = [
    ...compileEach(components, (component, index) =>
      compileComponent(file, component, index === 0 ? '__tpl' : `__tpl${index}`),
    ),
    ...compileEach(fragments, (fragment, index) => compileFragment(file, fragment, `__frag${index}`)),
  ];
  if (errors.length > 0) throw TemplateError.together(errors);

  // A file with a list imports Node's cloneNode and insertBefore from thane/runtime/dom, which every such
  // file of the app shares. One that imports thane by a path of its own (a test) declares the pair, once,
  // before its first component or fragment at the top level.
  const servicesImport = findServicesImport(sourceFile);
  const spec = servicesImport?.moduleSpecifier ?? '';
  const helpers = new Set(compiled.flatMap((component) => [...component.helpers]));
  const domPrototype = helpers.has(BIND_FN.KEYED_RECONCILER);
  const importsDomPrototype = domPrototype && (spec === 'thane' || spec.startsWith('thane/'));
  if (domPrototype && !importsDomPrototype) {
    const inOrder = [...compiled].sort((a, b) => a.statement.pos - b.statement.pos);
    const first = inOrder.find((component) => component.statement.parent === sourceFile) ?? inOrder[0]!;
    first.declarations += '\n  const { cloneNode: _cloneNode, insertBefore: _insertBefore } = Node.prototype;';
  }

  const keepsSignals = servicesImport !== null && options.hotModule !== undefined && keepSignalsHot(file, components);

  for (const { statement, declarations } of compiled) {
    const code = declarations.trim();
    if (!code) continue;
    const at = statement.getStart(sourceFile);
    edits.push({ start: at, end: at, replacement: code + '\n\n' });
  }

  // Update imports: defineComponent and definePage go, and the helpers the compiled code calls come from
  // the compiler's entry
  if (servicesImport) {
    const filteredImport: typeof servicesImport = {
      ...servicesImport,
      namedImports: servicesImport.namedImports.filter((n) => n !== FN.DEFINE_COMPONENT && n !== FN.DEFINE_PAGE),
    };
    // The registration functions, the styles switch, and exactly the helpers the binding code calls
    const required = [...helpers].sort((a, b) => importRank(a) - importRank(b));
    const newImport = generateUpdatedImport(filteredImport, required, importsDomPrototype, keepsSignals);
    edits.push({
      start: servicesImport.start,
      end: servicesImport.end,
      // Styles are switched on before a statement of the module runs: a `mount()` in the same file, which
      // sets the component up at once, finds them on
      replacement: helpers.has(BIND_FN.ENABLE_STYLES) ? `${newImport}\n${BIND_FN.ENABLE_STYLES}();` : newImport,
    });
  }

  // Every other html template of the file is empty at run time: nothing reads a template as a value, and its
  // expressions (a child call among them) must not run
  const emptyTemplates = (node: ts.Node): void => {
    if (isHtmlTemplate(node)) {
      const start = node.tag.getStart(sourceFile);
      const end = node.getEnd();
      if (!edits.some((edit) => edit.start < end && start < edit.end)) edits.push({ start, end, replacement: '``' });
      return;
    }
    node.forEachChild(emptyTemplates);
  };
  emptyTemplates(sourceFile);

  return applyEdits(source, options.edits ? [...edits, ...options.edits] : edits);
};

/**
 * `thane dev`: each `const name = signal(…)` at the top level of a component's setup becomes
 * `const name = __hotSignal(signal(…), 'name')`, and one at the top level of the file passes the file's module
 * key too. The page's hot runtime then starts the signal of an instance mounted again with new code from the
 * old instance's signal of its name (runtime/hot.ts). Returns whether there was one.
 */
const keepSignalsHot = (file: FileCompilation, components: readonly ComponentDeclaration[]): boolean => {
  const { sourceFile, edits, options } = file;
  let kept = false;
  const keep = (statements: readonly ts.Statement[], module?: string): void => {
    for (const { name, call } of constSignalDeclarations(statements)) {
      edits.push(...hotSignalEdits(sourceFile, call, name, module));
      kept = true;
    }
  };
  keep(sourceFile.statements, options.hotModule);
  for (const { call } of components) {
    const body = getSetupFunction(call)?.body;
    if (body && ts.isBlock(body)) keep(body.statements);
  }
  return kept;
};

/** A template, compiled: a component's, an exported fragment's or a slot's */
interface CompiledTemplate {
  /** Its static templates: its own, unless it holds nothing, and those of its lists and its slots */
  declarations: string;
  /** Its own markup is among them */
  hasMarkup: boolean;
  /** What its binding function does; '' when there is nothing to bind */
  bindings: string;
  /** The bindings read the template's elements (`_ns`) */
  elementList: boolean;
  /** The runtime helpers that the bindings call */
  helpers: Set<string>;
}

/** What a template is compiled as */
interface TemplateUse {
  /** A fragment, exported or passed as a prop: its code places the copy that it binds (see generateInitBindingsFunction) */
  fragment?: boolean;
  /** The component's props typed Fragment, which the template can mount (`${props.body}`) */
  slotProps?: ReadonlySet<string>;
  /** The signals whose first value the template holds and needs no write of (see held-signals.ts) */
  held?: ReadonlySet<string>;
}

/** The binding function of a compiled template. It is passed the template's elements when it reaches them by position */
const bindingFunction = ({ elementList, bindings }: CompiledTemplate): string =>
  `(${elementList ? '_ctx, _ns' : '_ctx'}) => {\n  ${bindings}\n  }`;

/** The value that a fragment's template becomes, which another template mounts (see runtime/fragment.ts) */
const fragmentValue = (name: string, compiled: CompiledTemplate): string =>
  `{ t: ${name}${compiled.bindings && `, b: ${bindingFunction(compiled)}`} }`;

/**
 * The children of a template by the branch or the list whose template holds them, which mounts them ('' for the
 * template's own), each with its props as its parent passes them, and the runtime helpers that the props call.
 *
 * A child's props are read when it mounts. Those that read a signal are passed as getters (see child-props.ts), and
 * those that read the item or index of a list around the directive that mounts it (an outer row, for a child in a
 * row's branch or in an inner row) follow that row's signal: the child gets the props for the row's new item (its own
 * row's are given by the row's update).
 */
const placeMounts = (part: TemplatePart, mounts: readonly ChildMount[]) => {
  const templates = templatesOf(part);
  const byTemplate = new Map<string, ChildMount[]>();
  const helpers = new Set<string>();
  const pass = (child: ChildCall, { of, rows }: PlacedTemplate, name: string, slots: readonly number[] = []): void => {
    const passed = childProps(child.propsExpression, slots, rows, name);
    if (passed) {
      child.propsExpression = passed.props;
      child.live = passed.live;
      child.remounts = passed.remounts;
      for (const helper of passed.helpers) helpers.add(helper);
    }
    child.follows = throughRows(child.propsExpression, rows, of).signals;
  };
  for (const mount of mounts) {
    // The last template that holds its placeholder is the innermost, and the first is the component's own
    const mark = anchorMark(mount.anchorId, '.');
    const holder = templates.findLast(({ of }, i) => i === 0 || of.template.includes(mark))!;
    if (!mount.fragment) pass(mount, holder, `_lv${mount.index}`, mount.slots);
    const beside = byTemplate.get(holder.of.id);
    if (beside) beside.push(mount);
    else byTemplate.set(holder.of.id, [mount]);
  }
  for (const list of templates) {
    if (isRow(list.of) && list.of.componentRow) pass(list.of.componentRow, list, `_lv_${list.of.id}`);
  }
  return { byTemplate, helpers };
};

/**
 * Compile a template: inline its fragments, process it, place its children's hosts and generate its binding code.
 * It is declared as `name`. A template error that has no place of its own is located in it: where the text it is about
 * is written, or else at its start.
 */
const compileTemplate = (
  file: FileCompilation,
  node: ts.TaggedTemplateExpression,
  values: FirstValues,
  name: string,
  use: TemplateUse = {},
): CompiledTemplate => {
  try {
    return compileTemplateOf(file, node, values, name, use);
  } catch (error) {
    if (error instanceof TemplateError) {
      const text = node.getText(file.sourceFile);
      // Errors about the same text are about each place it is written in, in their order
      const from = new Map<string, number>();
      for (const one of error.all()) {
        if (one.position !== undefined) continue;
        const written = one.near ? text.indexOf(one.near, from.get(one.near)) : -1;
        if (one.near && written >= 0) from.set(one.near, written + one.near.length);
        one.at(node.getStart(file.sourceFile) + Math.max(written, 0));
      }
    }
    throw error;
  }
};

const compileTemplateOf = (
  file: FileCompilation,
  node: ts.TaggedTemplateExpression,
  values: FirstValues,
  name: string,
  { fragment = false, slotProps = new Set(), held }: TemplateUse,
): CompiledTemplate => {
  const { emit } = file;
  // The templates passed to children as props, each compiled here, in this scope, into the value the child mounts
  const slots: CompiledTemplate[] = [];
  const compileSlot = (template: ts.TaggedTemplateExpression): string => {
    const slotName = `${name}_s${slots.length}`;
    const slot = compileTemplate(file, template, values, slotName, { fragment: true, slotProps });
    slots.push(slot);
    return fragmentValue(slotName, slot);
  };
  const children: ChildMount[] = [];
  const text = templateSource(node, { file, mounts: children, slotProps, compileSlot });
  // A fragment or a slot stands in a template of its own file, or of another: its first element says in what
  const foreign = fragment ? foreignByName(text) : undefined;
  const part = processTemplate(text, values, file.ids, foreign && foreignElement(foreign));

  // A ref in a branch of a list row would name one row's element (THANE016), as a ref in the row itself does
  for (const { of, rows } of templatesOf(part)) {
    const ref = rows.length > 0 && !isRow(of) ? of.events.find((event) => event.ref) : undefined;
    if (ref) throw refInRow(ref.handlerExpression);
  }

  const mounts = placeMounts(part, children);
  const childHosts = placeChildHosts(children, part, emit, foreign);
  const generated = generateInitBindingsFunction({
    part,
    emit,
    mounts: mounts.byTemplate,
    childHosts,
    fragment,
    held,
    foreign,
  });
  const { bindings, conditionals, whenElse, repeats, events } = part;
  const isBound = [bindings, conditionals, whenElse, repeats, events, children].some((all) => all.length > 0);

  // The slots' static templates go with this template's, and their helpers with its own
  return {
    declarations: [
      ...(part.template ? [generateStaticTemplate(part.template, name, foreign, generated.helpers)] : []),
      ...generated.staticTemplates,
      ...slots.map((slot) => slot.declarations),
    ].join('\n'),
    hasMarkup: part.template !== '',
    bindings: isBound ? generated.code.trim() : '',
    elementList: generated.elementList,
    helpers: new Set([...generated.helpers, ...mounts.helpers, ...slots.flatMap((slot) => [...slot.helpers])]),
  };
};

/**
 * Compile one component: its template, its binding code in its return object, the registration name (and a derived
 * selector) at its call, and its template, `templateName`, as the call's last argument. The edits go into the file's
 * list; the static templates are returned, for the file to place before the component's statement.
 */
const compileComponent = (
  file: FileCompilation,
  { name, call, statement, selector, page }: ComponentDeclaration,
  templateName: string,
): CompiledComponent => {
  const { sourceFile, edits, options } = file;
  const setup = getSetupFunction(call);
  // The first values of the signals the template can read: the component's own, over the module's
  const values = setup
    ? findSignalInitializers(ts.isBlock(setup.body) ? setup.body.statements : [], file.moduleSignals, setup.parameters)
    : file.moduleSignals;
  // The signal detector resolves a template's calls in the component's scope
  const scope = setup && templateScopeOf(sourceFile, setup, typesOf(options, file.filePath));
  setTemplateScope(scope);
  const { object, template } = setup ? returnOf(setup) : {};

  let compiled: CompiledTemplate | undefined;
  if (setup && scope && template) {
    // The setup's signals that still hold their declared value when the bindings start, where the template holds
    // that value: a binding does not write it again. `thane dev` gives a signal the value it had before a hot
    // update, so there every first write stays.
    const held = options.hotModule === undefined ? [...signalsHeldAtBind(setup, template, object)] : [];
    compiled = compileTemplate(file, template, values, templateName, {
      slotProps: slotPropsOf(call),
      held: new Set(
        held.filter((signal) => {
          const value = values.get(signal);
          return value !== undefined && initialValueMarkup(value);
        }),
      ),
    });
    checkUnsure(compiled, scope, name);
    // A binding that reads a prop subscribes to what the parent handed over for the props to follow
    if (scope.followsProps()) {
      compiled.bindings = `const ${PROPS} = ${BIND_FN.PROPS_FOLLOWED}(_ctx.props);\n    ${compiled.bindings}`;
      compiled.helpers.add(BIND_FN.PROPS_FOLLOWED);
    }
    // A template that reads one of the binding code's own names would read the compiler's value (THANE012)
    checkBindingNames(setup, compiled.bindings);
  }

  // The lean registration function is for a component without styles and lifecycle hooks, so that the bundler leaves
  // the styles out of an app that has none. A component whose setup may create what it owns has the full one too,
  // which disposes that
  const { hasStyles, hasHooks } = featuresOf(object);
  const register =
    hasStyles || hasHooks || (setup && createsOwned(setup))
      ? BIND_FN.REGISTER_COMPONENT
      : BIND_FN.REGISTER_COMPONENT_LEAN;

  // `defineComponent<…>(` becomes the registration call, and the selector goes in as its first argument, under its own
  // name or the short one planned for this build. A page's own first argument, its route's pattern, is for the types:
  // the selector is written over it. So it is over a selector written in a component's call, which the lint rule
  // reports (THANE409)
  const pattern = page ? call.arguments[0] : writtenSelector(call);
  edits.push({
    start: call.expression.getStart(sourceFile),
    end: pattern ? pattern.getEnd() : call.arguments.pos,
    replacement: `${register}('${file.emit.selector(selector)}'${pattern ? '' : ', '}`,
  });

  const bind = compiled?.bindings && `\n  __b: ${bindingFunction(compiled)},`;
  if (object) {
    // The binding function becomes the object's first property. It is listed after the edits that take a property out:
    // applyEdits applies edits that start at one position in list order, each in front of the text already there
    edits.push(...deadProperties(object, !!compiled?.hasMarkup));
    const at = object.getStart(sourceFile) + 1;
    if (bind) edits.push({ start: at, end: at, replacement: bind });
  } else if (template) {
    // A template returned alone becomes the object that the setup returns
    const replacement = bind ? `({${bind}\n})` : '({})';
    edits.push({ start: template.getStart(sourceFile), end: template.getEnd(), replacement });
  }

  // The compiled template is the registration call's last argument: after the last one written, so that a
  // trailing comma stays one
  if (compiled?.hasMarkup) {
    const at = call.arguments.at(-1)?.getEnd() ?? call.getEnd() - 1;
    edits.push({ start: at, end: at, replacement: `, ${templateName}` });
  }

  return {
    statement,
    declarations: compiled?.declarations ?? '',
    helpers: new Set([register, ...(hasStyles ? [BIND_FN.ENABLE_STYLES] : []), ...(compiled?.helpers ?? [])]),
  };
};

/** Where a static template is declared: `__tpl_b0 = __T(` */
const MADE_TEMPLATE = new RegExp(` = (${BIND_FN.TEMPLATE}|${BIND_FN.FOREIGN_TEMPLATE})\\(`, 'g');

/**
 * Compile an exported fragment into the value another module's template mounts: its static template, `templateName`,
 * and the function that binds a copy of it, closed over the module. Its static templates are marked pure, so a
 * fragment no module uses is dropped.
 */
const compileFragment = (
  file: FileCompilation,
  { name, statement, template }: FragmentDeclaration,
  templateName: string,
): CompiledComponent => {
  const { sourceFile, edits } = file;
  // The signal detector resolves the template's calls in the module's scope
  const scope = templateScopeOf(sourceFile, undefined, typesOf(file.options, file.filePath));
  setTemplateScope(scope);
  const compiled = compileTemplate(file, template, file.moduleSignals, templateName, { fragment: true });
  checkUnsure(compiled, scope, name);
  edits.push({
    start: template.getStart(sourceFile),
    end: template.getEnd(),
    replacement: fragmentValue(templateName, compiled),
  });
  return {
    statement,
    declarations: compiled.declarations.replace(MADE_TEMPLATE, ' = /* @__PURE__ */ $1('),
    helpers: compiled.helpers,
  };
};
