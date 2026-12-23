/** Reactive binding compiler — source transformation and template processing. */

import ts from 'typescript';
import type { ImportInfo, TemplateInfo } from '../../types.js';
import {
  findSignalInitializers,
  findComponentDeclarations,
  type ComponentDeclaration,
  writtenSelector,
  findExportedFragments,
  type FragmentDeclaration,
  isHtmlTemplate,
  isAsyncComputedCall,
  underOwnLoading,
  constSignalDeclarations,
  hotSignalEdits,
  applyEdits,
  type SourceEdit,
  createSourceFile,
  sourceCache,
  replaceReferences,
  expressionReferencesIdentifier,
  BIND_FN,
  FN,
} from '../../utils/index.js';
import { constantOf, getSetupFunction, unwrapParens, writtenValue } from '../../utils/component-ast.js';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { ASYNC_KEPT, ASYNC_LOADED } from '../../../contracts/index.js';
import { checkBindingNames } from './binding-names.js';
import type {
  BindingInfo,
  ChildMountInfo,
  ConditionalBlock,
  WhenElseBlock,
  RepeatBlock,
  EventBinding,
  EmitOptions,
  LiveProp,
  TemplateNames,
} from './types.js';
import { compileCssTemplate, declaresOwnCssTag, isCssTaggedTemplate } from '../minification/css-transform.js';
import type { SelectorMap } from '../minification/selector-minifier.js';
import type { ListFeatures } from './list-features.js';
import { processHtmlTemplateWithConditionals } from './template-processing.js';
import { anchorMark } from './template-utils.js';
import { placeChildHosts } from './child-hosts.js';
import { walkDirectives } from './directive-tree.js';
import { ROW_OF_DIRECTIVE_FIX, itemRowSignals, refInRow } from './repeat-analysis.js';
import { childProps } from './child-props.js';
import {
  PROPS,
  foreignByName,
  foreignElement,
  initialValueMarkup,
  setTemplateScope,
  type ForeignRoot,
} from '../../utils/html-parser/index.js';
import { BIND_ATTRIBUTE, MarkupReader, boundWrite, withoutComments } from '../../utils/template-markup.js';
import { asWritten, plainTemplates } from './plain-code.js';
import { templateScopeOf, type TypesOfFile } from './template-scope.js';
import { signalsHeldAtBind } from './held-signals.js';
import type { CalleeKinds } from '../../utils/callee-kinds.js';
import { asyncWhen, controlFlowError, narrowing, substituteInTemplate, type BranchKinds } from './control-flow.js';

// ============================================================================
// Lifecycle hook stripping
// ============================================================================

/** Property names eligible for dead-code removal when their body is empty */
const STRIPPABLE_LIFECYCLE = new Set(['onMount', 'onDestroy']);

/** Properties that should be stripped when a compiled template is injected */
const STRIPPABLE_TEMPLATE = new Set(['template']);

/** A hook that does nothing: an arrow function, a function expression or a method whose block body is empty. */
const isEmptyHook = (node: ts.Node): boolean =>
  (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node)) &&
  !!node.body &&
  ts.isBlock(node.body) &&
  node.body.statements.length === 0;

/** The name of a return object's property, written as an identifier or a string; null for any other */
const propertyName = (prop: ts.ObjectLiteralElementLike): string | null =>
  prop.name && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) ? prop.name.text : null;

/**
 * The setup function's return objects, in source order: every `return {…}` in its body,
 * at any depth, but not inside a nested function-like (arrow, function expression or
 * declaration, method, accessor, constructor). A concise body's object literal is its single
 * return. With several, the last one is the component's (THANE412 reports the others).
 */
export const findReturnObjects = (setup: ts.ArrowFunction | ts.FunctionExpression): ts.ObjectLiteralExpression[] => {
  if (!ts.isBlock(setup.body)) {
    const body = writtenValue(setup.body);
    return ts.isObjectLiteralExpression(body) ? [body] : [];
  }
  const objects: ts.ObjectLiteralExpression[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node)) return;
    const value = ts.isReturnStatement(node) && node.expression ? writtenValue(node.expression) : undefined;
    if (value && ts.isObjectLiteralExpression(value)) objects.push(value);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(setup.body, visit);
  return objects;
};

/**
 * The html template a setup returns alone, `() => html`…`` or `return html`…``, when that is what it returns
 * (it has no return object): the component's template, as if it returned `{ template }`.
 */
export const findReturnedTemplate = (
  setup: ts.ArrowFunction | ts.FunctionExpression,
): ts.TaggedTemplateExpression | undefined => {
  const templateOf = (node: ts.Expression): ts.TaggedTemplateExpression | undefined => {
    const value = writtenValue(node);
    return ts.isTaggedTemplateExpression(value) && isHtmlTemplate(value) ? value : undefined;
  };
  if (!ts.isBlock(setup.body)) return templateOf(setup.body);
  let found: ts.TaggedTemplateExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) found = templateOf(node.expression) ?? found;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(setup.body, visit);
  return found;
};

/** Calls a setup makes that create nothing a component owns: thane's signals, components and template markers */
const OWNERLESS_CALLS: ReadonlySet<string> = new Set([
  'signal',
  'batch',
  'untrack',
  FN.DEFINE_COMPONENT,
  FN.DEFINE_PAGE,
  'ref',
  FN.HTML,
  FN.CSS,
  FN.WHEN,
  FN.REPEAT,
]);

/** Calls that create what the running setup or effect owns */
const OWNED_CALLS: ReadonlySet<string> = new Set(['computed', 'effect', 'onCleanup', FN.LINKED]);

/**
 * Whether a component's setup may create what the component disposes when it is destroyed (a computed, an
 * effect, a linked signal, an onCleanup function): it calls computed(), effect(), linked() or onCleanup(), or,
 * while it runs, makes any call or `new` other than thane's signals and markers (a helper may create them). A
 * call inside a function the setup declares, such as a handler, runs later, outside the setup, and owns nothing.
 * (A component with `onMount` has the full factory anyway.)
 */
const createsOwned = (setup: ts.FunctionLikeDeclaration): boolean => {
  let found = false;
  const visit = (node: ts.Node, running: boolean): void => {
    if (found) return;
    // A template's expressions are compiled into the binding code, which runs after the setup
    if (
      ts.isTaggedTemplateExpression(node) &&
      ts.isIdentifier(node.tag) &&
      (node.tag.text === FN.HTML || node.tag.text === FN.CSS)
    ) {
      return;
    }
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const callee = ts.isIdentifier(node.expression) ? node.expression.text : undefined;
      if ((callee && OWNED_CALLS.has(callee)) || (running && !(callee && OWNERLESS_CALLS.has(callee)))) {
        found = true;
        return;
      }
    }
    const runsNow = running && !ts.isFunctionLike(node);
    ts.forEachChild(node, (child) => visit(child, runsNow));
  };
  if (setup.body) ts.forEachChild(setup.body, (child) => visit(child, true));
  return found;
};

/** Detect the styles/lifecycle feature flags of the defineComponent return object. */
const detectFeatures = (
  returnObj: ts.ObjectLiteralExpression | undefined,
): { hasStyles: boolean; hasLifecycle: boolean; hasMount: boolean } => {
  let hasStyles = false;
  let hasLifecycle = false;
  let hasMount = false;

  for (const prop of returnObj?.properties ?? []) {
    const name = propertyName(prop);
    if (!name) continue;
    // Inline css``, an imported stylesheet or a variable
    if (name === 'styles') hasStyles = true;
    // A hook in any form (`onMount: () => …`, `onMount() {…}`, `onMount: start`, `{ onMount }`), unless it does nothing
    const hook = ts.isPropertyAssignment(prop) ? prop.initializer : prop;
    if (STRIPPABLE_LIFECYCLE.has(name) && !isEmptyHook(hook)) {
      hasLifecycle = true;
      if (name === 'onMount') hasMount = true;
    }
  }

  return { hasStyles, hasLifecycle, hasMount };
};

/**
 * The removals that strip empty lifecycle hooks, and the `template` property once the template
 * is compiled, from the component's return object. Styles and non-empty hooks are kept: the
 * runtime needs them.
 */
const deadPropertyRemovals = (
  source: string,
  sf: ts.SourceFile,
  returnObj: ts.ObjectLiteralExpression,
  hasCompiledTemplate: boolean,
): SourceEdit[] => {
  const removals: SourceEdit[] = [];

  for (const prop of returnObj.properties) {
    // A shorthand property is a variable, which may be read elsewhere: it stays
    if (!ts.isPropertyAssignment(prop) && !ts.isMethodDeclaration(prop)) continue;
    const name = propertyName(prop);
    if (!name) continue;

    // ── Strippable properties ──
    const hook = ts.isPropertyAssignment(prop) ? prop.initializer : prop;
    const shouldStripLifecycle = STRIPPABLE_LIFECYCLE.has(name) && isEmptyHook(hook);
    const shouldStripTemplate = hasCompiledTemplate && STRIPPABLE_TEMPLATE.has(name) && ts.isPropertyAssignment(prop);

    if (!shouldStripLifecycle && !shouldStripTemplate) continue;

    // Calculate the full removal range including leading/trailing comma + whitespace
    let start = prop.getStart(sf);
    let end = prop.getEnd();

    // Extend to eat the trailing comma if present
    const textAfter = source.substring(end);
    const trailingCommaMatch = textAfter.match(/^\s*,/);
    if (trailingCommaMatch) {
      end += trailingCommaMatch[0].length;
    }

    // Extend to eat the preceding whitespace/newline so we don't leave blank lines
    const textBefore = source.substring(0, start);
    const precedingWhitespaceMatch = textBefore.match(/[\t ]*$/);
    if (precedingWhitespaceMatch) {
      start -= precedingWhitespaceMatch[0].length;
      // Also eat a preceding newline if present
      if (start > 0 && source[start - 1] === '\n') {
        start--;
        if (start > 0 && source[start - 1] === '\r') start--;
      }
    }

    removals.push({ start, end, replacement: '' });
  }

  return removals;
};
import { generateInitBindingsFunction, generateStaticTemplate, generateUpdatedImport } from './codegen.js';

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

// ============================================================================
// defineComponent Support
// ============================================================================

/** Where a directive call takes a template: when()'s branches, and repeat()'s `empty` option */
export const templateArguments = (call: ts.CallExpression): ts.Expression[] => {
  if (!ts.isIdentifier(call.expression)) return [];
  if (call.expression.text === FN.WHEN) return call.arguments.slice(1, 3);
  const options = call.expression.text === FN.REPEAT ? call.arguments[2] : undefined;
  if (!options || !ts.isObjectLiteralExpression(options)) return [];
  // `empty: spinner`, or the shorthand `{ empty }` of a fragment named empty
  return options.properties.flatMap((p) =>
    ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'empty'
      ? [p.initializer]
      : ts.isShorthandPropertyAssignment(p) && p.name.text === 'empty'
        ? [p.name]
        : [],
  );
};

/** A child component or imported fragment of a template, and its index in the file, which names its variables */
interface OwnMount {
  cm: ChildMountInfo;
  globalIndex: number;
  /** The row signals of the lists around the directive that mounts it whose items its props read */
  follows?: string[];
}

/**
 * The row signals of the lists in `rows` (outermost first) whose item or index `props` reads, each added to
 * its list's row signals: `item$v` for a read of an item that is a signal (`item()`), `item$` for the item
 * itself, `index$`. A name of an inner list (`own`, the list whose row holds the child, included) shadows the
 * same name of an outer one.
 */
const followedRows = (props: string, rows: readonly RepeatBlock[], own?: RepeatBlock): string[] => {
  const shadowed = new Set(own ? [own.itemVar, own.indexVar] : []);
  const follows: string[] = [];
  for (let k = rows.length - 1; k >= 0; k--) {
    const row = rows[k]!;
    const signals = [
      ...(shadowed.has(row.itemVar) ? [] : itemRowSignals(props, row.itemVar).signals),
      ...(row.indexVar && !shadowed.has(row.indexVar) && expressionReferencesIdentifier(props, row.indexVar)
        ? [`${row.indexVar}$`]
        : []),
    ];
    for (const signal of signals) {
      row.rowSignalVars ??= [];
      if (!row.rowSignalVars.includes(signal)) row.rowSignalVars.push(signal);
      follows.push(signal);
    }
    shadowed.add(row.itemVar).add(row.indexVar);
  }
  return follows;
};

/**
 * Where a component's templates find their fragments, the uses of each fragment that were inlined, and the
 * children and imported fragments the templates hold, each given its placeholder as the text is read
 */
interface InlineScope {
  sourceFile: ts.SourceFile;
  /** Each fragment inlined, by its template, with the names that used it */
  inlined: Map<ts.TaggedTemplateExpression, Set<ts.Identifier>>;
  file: FileCompilation;
  /** The children and imported fragments found, in the order their placeholders were written */
  mounts: OwnMount[];
  /** The component's props typed Fragment, which its template mounts (`${props.body}`) */
  slotProps: ReadonlySet<string>;
  /** Compiles a template passed to a child as a prop into the value the child mounts (`{ t, b }`) */
  compileSlot: (template: ts.TaggedTemplateExpression) => string;
}

/**
 * The placeholder of a child component call (`Card({ … })`, to a component the file can call) or of an imported
 * fragment named (`Spinner`), recorded in the scope's mounts; null for anything else. An imported fragment
 * without `${}` is written out in its place instead.
 */
const placeholderOf = (node: ts.Expression, scope: InlineScope): string | null => {
  const { file, sourceFile } = scope;
  const add = (cm: Omit<ChildMountInfo, 'anchorId'>): string => {
    const anchorId = `b${file.nextId++}`;
    scope.mounts.push({ cm: { ...cm, anchorId }, globalIndex: file.mountCount++ });
    return anchorMark(anchorId, '.');
  };
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    const component = file.names.components.get(node.expression.text);
    if (!component) return null;
    const props = node.arguments[0];
    const slots: number[] = [];
    return add({
      componentName: node.expression.text,
      selector: component.selector,
      propsExpression: props ? withSlots(props, scope, slots) : '{}',
      slots,
    });
  }
  // A prop of the component typed Fragment: the template the parent passed, mounted here
  if (isSlotRead(node, scope)) {
    return add({ componentName: node.getText(sourceFile), selector: '', propsExpression: '', fragment: true });
  }
  if (ts.isIdentifier(node)) {
    const fragment = file.names.fragments.get(node.text);
    if (!fragment) return null;
    return fragment.staticText ?? add({ componentName: node.text, selector: '', propsExpression: '', fragment: true });
  }
  return null;
};

/** `props.body`, where `body` is a prop of the component typed Fragment */
const isSlotRead = (node: ts.Expression, scope: InlineScope): node is ts.PropertyAccessExpression =>
  ts.isPropertyAccessExpression(node) &&
  ts.isIdentifier(node.expression) &&
  node.expression.text === 'props' &&
  scope.slotProps.has(node.name.text);

/**
 * A child call's props as the parent's code passes them: each html template written as a prop's value (or a const
 * of one, named), compiled into the value the child mounts, in the parent's scope. `slots` is given the places
 * of those props among the object's properties.
 */
const withSlots = (props: ts.Expression, scope: InlineScope, slots: number[]): string => {
  const { sourceFile } = scope;
  const text = props.getText(sourceFile);
  if (!ts.isObjectLiteralExpression(props)) return text;
  const start = props.getStart(sourceFile);
  const edits: SourceEdit[] = [];
  for (const [index, property] of props.properties.entries()) {
    const value = ts.isPropertyAssignment(property)
      ? property.initializer
      : ts.isShorthandPropertyAssignment(property)
        ? property.name
        : undefined;
    let template: ts.TaggedTemplateExpression | null = null;
    if (value && ts.isTaggedTemplateExpression(value) && isHtmlTemplate(value)) template = value;
    else if (value && ts.isIdentifier(value)) {
      template = resolveTemplateIdentifier(value);
      // Its template is compiled here: the const's own template is not needed for this use
      if (template) scope.inlined.set(template, (scope.inlined.get(template) ?? new Set()).add(value));
    }
    if (!template) continue;
    slots.push(index);
    const compiled = scope.compileSlot(template);
    const at = ts.isShorthandPropertyAssignment(property) ? property : value!;
    edits.push({
      start: at.getStart(sourceFile) - start,
      end: at.getEnd() - start,
      replacement: ts.isShorthandPropertyAssignment(property) ? `${property.name.text}: ${compiled}` : compiled,
    });
  }
  return applyEdits(text, edits);
};

/**
 * The props of a component typed Fragment, read from its props type as written in the file: `defineComponent<{
 * title: string; body: Fragment }>`, or an interface or type alias of the file it names. A prop typed Fragment
 * or `Fragment | undefined` is a slot.
 */
const slotPropsOf = (call: ts.CallExpression, sourceFile: ts.SourceFile): Set<string> => {
  const slots = new Set<string>();
  const isFragmentType = (type: ts.TypeNode | undefined): boolean =>
    !!type &&
    ((ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === 'Fragment') ||
      (ts.isUnionTypeNode(type) && type.types.some(isFragmentType)) ||
      (ts.isParenthesizedTypeNode(type) && isFragmentType(type.type)));
  const visit = (type: ts.TypeNode | undefined, seen: Set<string>): void => {
    if (!type) return;
    if (ts.isTypeLiteralNode(type)) {
      for (const member of type.members) {
        if (ts.isPropertySignature(member) && ts.isIdentifier(member.name) && isFragmentType(member.type)) {
          slots.add(member.name.text);
        }
      }
    } else if (ts.isIntersectionTypeNode(type)) {
      for (const part of type.types) visit(part, seen);
    } else if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && !seen.has(type.typeName.text)) {
      const name = type.typeName.text;
      for (const statement of sourceFile.statements) {
        if (ts.isTypeAliasDeclaration(statement) && statement.name.text === name)
          visit(statement.type, new Set([...seen, name]));
        if (ts.isInterfaceDeclaration(statement) && statement.name.text === name) {
          visit(ts.factory.createTypeLiteralNode(statement.members), new Set([...seen, name]));
        }
      }
    }
  };
  visit(call.typeArguments?.[0], new Set());
  return slots;
};

/**
 * THANE403 for a value in content that is a template by its type and in no form the compiler reads: what a computed,
 * a function, an object or a variable gives. A template is compiled where it is written, and is nothing to show when
 * the code runs.
 */
const refuseTemplateValue = (expr: ts.Expression, { sourceFile, file }: InlineScope): void => {
  const value = unwrapParens(expr);
  if (
    ts.isCallExpression(value) &&
    ts.isIdentifier(value.expression) &&
    /^(?:when|repeat)$/.test(value.expression.text)
  ) {
    return;
  }
  if (!file.options.types?.isTemplate(file.filePath, value.getStart(sourceFile), value.end)) return;
  const written = snippet(value.getText(sourceFile), 40);
  file.errors.push(
    new TemplateError(
      ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES,
      `\`\${${written}}\` gives a template when the code runs, and a template is compiled where it is written: nothing would show.`,
      ts.isIdentifier(value)
        ? `Declare it as the template itself, \`const ${snippet(value.text, 24)} = html\`…\`\`, and choose between two in a template: \`\${when(open(), A, B)}\`.`
        : 'Choose in the template, `${when(open(), A, B)}`; a function that makes markup is a component: `${Card({ name: name() })}`.',
    ).at(value.getStart(sourceFile)),
  );
};

/** Whether a name is a function the file declares */
const isFunctionOfFile = (name: ts.Identifier): boolean => {
  const held = constantOf(name);
  return held
    ? ts.isArrowFunction(held) || ts.isFunctionExpression(held)
    : name.getSourceFile().statements.some((s) => ts.isFunctionDeclaration(s) && s.name?.text === name.text);
};

/**
 * THANE007 for a row of a `repeat()` that is a call of something other than a component: a `when()`, another
 * `repeat()`, or a function of the file that gives a template. The list calls it as a component, which it is not.
 */
const refuseCalledRow = (call: ts.CallExpression, { sourceFile, file }: InlineScope): void => {
  const row = call.arguments[1];
  if (!row || !ts.isArrowFunction(row) || ts.isBlock(row.body)) return;
  const body = unwrapParens(row.body);
  if (!ts.isCallExpression(body) || !ts.isIdentifier(body.expression)) return;
  const name = body.expression.text;
  if (file.names.components.has(name)) return;
  const directive = name === FN.WHEN || name === FN.REPEAT;
  if (!directive && !isFunctionOfFile(body.expression)) return;
  file.errors.push(
    new TemplateError(
      ErrorCode.REPEAT_ROW_ROOT,
      directive
        ? 'A `repeat()` row is only a directive, and a row is one element, which the list clones and keeps track of.'
        : `The row \`${snippet(body.getText(sourceFile), 30)}\` is a call of a function, and a row is a template or a component.`,
      directive
        ? ROW_OF_DIRECTIVE_FIX
        : `Write the template there, or make \`${snippet(name, 24)}\` a component: \`const ${snippet(name[0]!.toUpperCase() + name.slice(1), 24)} = defineComponent(…)\`.`,
    ).at(body.getStart(sourceFile)),
  );
};

/**
 * The text of an html template, with the fragments it uses inlined, at any depth: a `${name}` that names an
 * html`` const of the component or the module, an html template written as a whole `${}`, and, inside any
 * other `${}`, a fragment named where a directive takes a template (`when(open(), details, summary)`)
 * and the html templates written in it. A child component call and an imported fragment get their placeholder
 * (placeholderOf), as a whole `${}` and where a directive takes a template. when()'s narrowing form becomes the
 * branch it means, its form for an async computed becomes the conditionals it means (asyncStates), and
 * JavaScript's control flow of templates in content, a ternary of templates,
 * `cond && html\`…\`` and `items.map((item) => html\`…\`)`, is a build error that prints the directive to write
 * (THANE404, see control-flow.ts). The text is taken as written
 * (raw), like every directive template the parser cuts from it: the escape sequences stay in place until the
 * template is emitted. `path` holds the fragments being inlined, so a fragment that uses itself is left as it is
 * written.
 */
const extractAndInlineFragment = (
  tplNode: ts.TaggedTemplateExpression,
  scope: InlineScope,
  path: ReadonlySet<string> = new Set(),
): string => {
  const { sourceFile } = scope;
  const templateLiteral = tplNode.template;

  if (ts.isNoSubstitutionTemplateLiteral(templateLiteral)) return withoutComments(templateLiteral.rawText!);

  if (!ts.isTemplateExpression(templateLiteral)) return '';

  /** The text of the fragment `name` names, or null when it names none */
  const fragment = (name: ts.Identifier): string | null => {
    if (path.has(name.text)) return null;
    const resolved = resolveTemplateIdentifier(name);
    if (!resolved) return null;
    const uses = scope.inlined.get(resolved) ?? new Set();
    scope.inlined.set(resolved, uses.add(name));
    return extractAndInlineFragment(resolved, scope, new Set([...path, name.text]));
  };
  const template = (node: ts.TaggedTemplateExpression): string => extractAndInlineFragment(node, scope, path);
  const kinds: BranchKinds = {
    isFragment: (name) =>
      (!path.has(name.text) && resolveTemplateIdentifier(name) !== null) || scope.file.names.fragments.has(name.text),
    isComponent: (call) => ts.isIdentifier(call.expression) && scope.file.names.components.has(call.expression.text),
    isSlot: (node) => isSlotRead(node, scope),
  };
  const markup = new MarkupReader();
  let content = markup.read(templateLiteral.head.rawText!);
  for (const span of templateLiteral.templateSpans) {
    const expr = span.expression;
    const { place, tag } = markup;
    const inTag = place !== 'content';
    // Commented-out markup is not in the page, and neither is what it holds
    if (place === 'comment') {
      markup.skip(`\${${expr.getText(sourceFile)}}`);
      content += markup.read(span.literal.rawText!);
      continue;
    }
    const literal = markup.read(span.literal.rawText!);
    // bind:value=${name} / bind:checked=${on}: the property's binding, and the listener that writes the signal
    const bound = inTag ? BIND_ATTRIBUTE.exec(content) : null;
    if (bound) {
      const [written, property, quote] = bound as unknown as [string, 'value' | 'checked', string];
      const signal = expr.getText(sourceFile);
      const event = property === 'checked' || tag === 'select' ? 'change' : 'input';
      content =
        content.slice(0, content.length - written.length) +
        ` ${property}=\${${signal}()} @${event}=\${${boundWrite(signal, property)}}` +
        (quote && literal.startsWith(quote) ? literal.slice(1) : literal);
      continue;
    }
    const flow = inTag ? null : controlFlowError(expr, sourceFile, kinds);
    if (flow) throw flow;
    const states = inTag ? null : asyncStates(expr, fragment, template, scope);
    if (states !== null) {
      content += states + literal;
      continue;
    }
    // In a tag nothing is markup: a template, a fragment or a component there stays the value it is written as,
    // which the type check refuses, and its markup is not written into the tag
    const inlined = inTag
      ? null
      : ts.isIdentifier(expr)
        ? (fragment(expr) ?? placeholderOf(expr, scope))
        : ts.isTaggedTemplateExpression(expr) && isHtmlTemplate(expr)
          ? template(expr)
          : placeholderOf(expr, scope);
    if (!inTag && inlined === null) refuseTemplateValue(expr, scope);
    content += inlined ?? '${' + inlineInExpression(expr, sourceFile, fragment, template, scope) + '}';
    content += literal;
  }
  return content + markup.unclosed;
};

/**
 * The branch that the function a `when()` takes means, `(value) => html\`…\``: its template, which reads the value
 * again wherever the function reads its parameter, and so do the props of the children in it. A function whose
 * body is a `when()` means the template that holds it. `loaded` is for the function an async computed's `when()`
 * takes, whose value is what the computed has loaded.
 */
const narrowedBranch = (
  call: ts.CallExpression,
  fn: ts.ArrowFunction | ts.FunctionExpression,
  fragment: (name: ts.Identifier) => string | null,
  template: (node: ts.TaggedTemplateExpression) => string,
  scope: InlineScope,
  loaded = false,
): string => {
  const { param, value, body } = narrowing(call, fn, scope.sourceFile, loaded);
  const before = scope.mounts.length;
  if (ts.isTaggedTemplateExpression(body)) refuseWrappedWhen(body, scope.sourceFile);
  const held = ts.isTaggedTemplateExpression(body) ? template(body) : heldWhen(body, fragment, template, scope);
  const text = substituteInTemplate(held, param, value);
  for (const mount of scope.mounts.slice(before)) {
    mount.cm.propsExpression = replaceReferences(mount.cm.propsExpression, param, value);
  }
  return text;
};

/**
 * Whether the first argument of a `when()` is an async computed, which the call then shows the state of. The
 * type check says so where it read the file: an `AsyncComputed` that may not be missing (one that may be is a
 * condition, `when(found, …)`). Without it, a name the component or the module declares as `computed(async …)`
 * is one, and of anything else nothing is known (undefined).
 */
const isAsyncComputed = (node: ts.Expression, scope: InlineScope): boolean | undefined => {
  const { sourceFile, file } = scope;
  const types = file.options.types;
  const [start, end] = [node.getStart(sourceFile), node.end];
  if (types?.has(file.filePath)) {
    return (
      types.kindAt(file.filePath, start, end) === 'async-computed' && !types.mayBeMissing(file.filePath, start, end)
    );
  }
  const name = unwrapParens(node);
  if (!ts.isIdentifier(name)) return undefined;
  return isAsyncComputedCall(constantOf(name)) || undefined;
};

/** Whether a node is a call of `when()` */
const isWhenCall = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === FN.WHEN;

/**
 * Throws THANE014 for a template, written where a `when()` takes one, that holds one `when()` and nothing else:
 * `when(a, A, html\`${when(b, B, C)}\`)`. The `when()` itself goes there, `when(a, A, when(b, B, C))`, which is the
 * one way to write a chain. A fragment that holds a `when()` is given by its name, and is left alone.
 */
const refuseWrappedWhen = (node: ts.TaggedTemplateExpression, sourceFile: ts.SourceFile): void => {
  const literal = node.template;
  if (!ts.isTemplateExpression(literal) || literal.templateSpans.length !== 1) return;
  const span = literal.templateSpans[0]!;
  if (!isWhenCall(span.expression)) return;
  if (literal.head.text.trim() !== '' || span.literal.text.trim() !== '') return;
  throw new TemplateError(
    ErrorCode.WHEN_ARGUMENTS,
    `\`${snippet(node.getText(sourceFile))}\` is a template that holds one \`when()\` and nothing else, where a \`when()\` takes a template.`,
    'Write the `when()` itself there, without the template around it: `when(a(), A, when(b(), B, C))`.',
  ).at(node.getStart(sourceFile));
};

/**
 * The text of the template that holds a `when()` written where a `when()` takes a template: its own branches
 * inlined, and the states of an async computed written out. `when(a, A, when(b, B, C))` shows A, or else B, or
 * else C.
 */
const heldWhen = (
  call: ts.CallExpression,
  fragment: (name: ts.Identifier) => string | null,
  template: (node: ts.TaggedTemplateExpression) => string,
  scope: InlineScope,
): string =>
  asyncStates(call, fragment, template, scope) ??
  '${' + inlineInExpression(call, scope.sourceFile, fragment, template, scope) + '}';

/**
 * `${when(user, ready, { loading, failed })}`, the form `when()` has for an async computed (control-flow.ts), as the
 * conditionals it means, each between anchors of its own; null for any other expression. A function as `ready`
 * reads the computed's value wherever it reads its parameter. Throws THANE014 for what is not a template where one
 * goes.
 */
const asyncStates = (
  expr: ts.Expression,
  fragment: (name: ts.Identifier) => string | null,
  template: (node: ts.TaggedTemplateExpression) => string,
  scope: InlineScope,
): string | null => {
  const { sourceFile } = scope;
  if (!ts.isCallExpression(expr) || !ts.isIdentifier(expr.expression) || expr.expression.text !== FN.WHEN) return null;
  const first = expr.arguments[0];
  const parts = first ? asyncWhen(expr, sourceFile, isAsyncComputed(first, scope)) : null;
  if (!parts) return null;

  /** The text of a template where one is given: an html template, a `when()`, a fragment or a child component call; null for anything else */
  const templateOf = (node: ts.Expression): string | null =>
    ts.isTaggedTemplateExpression(node) && isHtmlTemplate(node)
      ? (refuseWrappedWhen(node, sourceFile), template(node))
      : isWhenCall(node)
        ? heldWhen(node, fragment, template, scope)
        : ((ts.isIdentifier(node) ? fragment(node) : null) ?? placeholderOf(node, scope));
  const state = (name: 'loading' | 'failed'): string | undefined => {
    const node = parts[name];
    const text = node && templateOf(node);
    if (node && text === null) {
      throw new TemplateError(
        ErrorCode.WHEN_ARGUMENTS,
        `\`when()\`'s \`${name}\` option, \`${snippet(node.getText(sourceFile))}\`, is not a template.`,
        `Make it an \`html\` template, a fragment or a component call: \`${name}: html\`<p>…</p>\`\`.`,
      ).at(node.getStart(sourceFile));
    }
    return text ?? undefined;
  };
  const show = (condition: string, text: string | undefined): string =>
    text === undefined ? '' : `\${${FN.WHEN}(${condition}, html\`${text}\`)}`;

  const { value, ready } = parts;
  // In the order they are written out, which is the order their children's placeholders are numbered in
  const loading = state('loading');
  const loaded =
    ts.isArrowFunction(ready) || ts.isFunctionExpression(ready)
      ? narrowedBranch(expr, ready, fragment, template, scope, true)
      : templateOf(ready);
  if (loaded === null) {
    throw new TemplateError(
      ErrorCode.WHEN_ARGUMENTS,
      `\`when()\`'s second argument, \`${snippet(ready.getText(sourceFile))}\`, is not a template.`,
      'Make it an `html` template, a fragment, a component call, or a function `(value) => html`…`` of what it loaded.',
    ).at(ready.getStart(sourceFile));
  }
  const failed = state('failed');
  const settled = `${value}.error() === undefined`;
  // In a branch of a condition on its `loading()`, nothing of it was on screen through the run: the value, or
  // the failure
  if (underOwnLoading(expr, sourceFile)) {
    return (
      show(`${settled} && ${value}.loading() && !${value}.${ASYNC_LOADED}`, loading) +
      show(`${settled} && (!${value}.loading() || ${value}.${ASYNC_LOADED})`, loaded) +
      show(`${value}.error() !== undefined`, failed)
    );
  }
  // The value that loaded still answers what the computed asks: a read of the same thing that fails keeps it
  const kept = `${value}.${ASYNC_LOADED} > ${ASYNC_KEPT}`;
  return (
    show(`${settled} && ${value}.loading() && !${value}.${ASYNC_LOADED}`, loading) +
    show(`(${settled} || ${kept}) && (!${value}.loading() || ${value}.${ASYNC_LOADED})`, loaded) +
    show(`${value}.error() !== undefined && !(${kept})`, failed)
  );
};

/**
 * The text of a `${}` expression, with the fragments named where a directive takes a template, and the html
 * templates written in it, inlined (see extractAndInlineFragment). A child component call or an imported fragment
 * where a directive takes a template becomes a template of its placeholder. A template left as it is keeps its text.
 * A `when()` written as a branch of a `when()` becomes the template that holds it: `when(a, A, when(b, B, C))`
 * shows A, or else B, or else C.
 */
const inlineInExpression = (
  expr: ts.Expression,
  sourceFile: ts.SourceFile,
  fragment: (name: ts.Identifier) => string | null,
  template: (node: ts.TaggedTemplateExpression) => string,
  scope: InlineScope,
): string => {
  const start = expr.getStart(sourceFile);
  const edits: SourceEdit[] = [];
  const visit = (node: ts.Node): void => {
    // A `when()` written as a branch of a `when()` is the template that holds it. Read where it is written, so
    // that what the branches mount is numbered in the order of the text
    const parent = node.parent;
    if (node !== expr && isWhenCall(node) && isWhenCall(parent) && parent.arguments.indexOf(node) > 0) {
      edits.push({
        start: node.getStart(sourceFile) - start,
        end: node.getEnd() - start,
        replacement: `html\`${heldWhen(node, fragment, template, scope)}\``,
      });
      return;
    }
    if (ts.isTaggedTemplateExpression(node) && isHtmlTemplate(node)) {
      if (isWhenCall(parent) && parent.arguments.indexOf(node) > 0) refuseWrappedWhen(node, sourceFile);
      const text = template(node);
      const literal = node.template;
      if (text !== literal.getText(sourceFile).slice(1, -1)) {
        edits.push({
          start: literal.getStart(sourceFile) - start,
          end: literal.getEnd() - start,
          replacement: `\`${text}\``,
        });
      }
      return;
    }
    if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression) && node.expression.text === FN.REPEAT) refuseCalledRow(node, scope);
      // when(value, (v) => html`…`, …): the branch reads the value again wherever it reads v
      const fn = node.arguments[1];
      if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === FN.WHEN &&
        fn &&
        (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))
      ) {
        edits.push({
          start: fn.getStart(sourceFile) - start,
          end: fn.getEnd() - start,
          replacement: `html\`${narrowedBranch(node, fn, fragment, template, scope)}\``,
        });
        for (const arg of node.arguments) if (arg !== fn) visit(arg);
        return;
      }
      for (const arg of templateArguments(node)) {
        const text = (ts.isIdentifier(arg) ? fragment(arg) : null) ?? placeholderOf(arg, scope);
        if (arg && text !== null) {
          // A shorthand property keeps its name: `{ empty }` → `{ empty: html\`…\` }`
          const name = ts.isShorthandPropertyAssignment(arg.parent) ? `${arg.getText(sourceFile)}: ` : '';
          edits.push({
            start: arg.getStart(sourceFile) - start,
            end: arg.getEnd() - start,
            replacement: `${name}html\`${text}\``,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(expr);
  return applyEdits(expr.getText(sourceFile), edits);
};

/** Every identifier of the file with the name `name` declares, other than the declaration and property names */
const referencesOf = (sourceFile: ts.SourceFile, name: ts.Identifier): ts.Identifier[] => {
  const found: ts.Identifier[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === name.text && node !== name) {
      const parent = node.parent;
      const isPropertyName =
        ((ts.isPropertyAccessExpression(parent) ||
          ts.isPropertyAssignment(parent) ||
          ts.isPropertyDeclaration(parent)) &&
          parent.name === node) ||
        (ts.isMethodDeclaration(parent) && parent.name === node);
      if (!isPropertyName) found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
};

/** The html template of the const that `name` reads, or null when it reads anything else */
const resolveTemplateIdentifier = (name: ts.Identifier): ts.TaggedTemplateExpression | null => {
  const init = constantOf(name);
  return init && ts.isTaggedTemplateExpression(init) && isHtmlTemplate(init) ? init : null;
};

/**
 * Find html`` templates in the setup's return objects only.
 * Fragment templates (const piece = html`...`) are intentionally skipped.
 */
const findHtmlTemplates = (sourceFile: ts.SourceFile, returnObjects: ts.ObjectLiteralExpression[]): TemplateInfo[] => {
  const templates: TemplateInfo[] = [];
  const seen = new Set<number>();

  const collectFromReturnObject = (obj: ts.ObjectLiteralExpression) => {
    for (const prop of obj.properties) {
      if (propertyName(prop) !== 'template') continue;
      // `template: html\`…\``, `template: view` of a template const, or that const's name alone, `template`
      const value = ts.isPropertyAssignment(prop)
        ? writtenValue(prop.initializer)
        : ts.isShorthandPropertyAssignment(prop)
          ? prop.name
          : undefined;
      let tplNode: ts.TaggedTemplateExpression | null = null;
      if (value && ts.isTaggedTemplateExpression(value) && isHtmlTemplate(value)) tplNode = value;
      else if (value && ts.isIdentifier(value)) tplNode = resolveTemplateIdentifier(value);

      if (!tplNode) continue;
      const start = tplNode.getStart(sourceFile);
      if (seen.has(start)) continue;
      seen.add(start);
      templates.push({
        node: tplNode,
        templateStart: start,
        templateEnd: tplNode.getEnd(),
      });
    }
  };

  returnObjects.forEach(collectFromReturnObject);
  return templates;
};

/** What a production build asks of the compiler; a development build passes nothing. */
export interface CompileOptions {
  /** Minify each compiled template and stylesheet where it is emitted */
  minify?: boolean | undefined;
  /** Selector renames planned for this build (see minification/selector-minifier.ts) */
  selectorMap?: SelectorMap | undefined;
  /** What the build's runtime keeps of the keyed reconciler (see list-features.ts); all of it when undefined */
  lists?: ListFeatures | undefined;
  /** Called when a compiled stylesheet defines `@keyframes` */
  onKeyframes?: (() => void) | undefined;
  /**
   * `thane dev`: the file's module key (hot-modules.ts). Each signal declared at the top level of a component's
   * setup, or of the file, then keeps its value through a hot update (see keepSignalsHot)
   */
  hotModule?: string | undefined;
  /**
   * What a called name is by its type, from the build's type check: a template's call of a name the file does
   * not declare is compiled as what it is (see template-scope.ts). Without it the syntax decides.
   */
  types?: CalleeKinds | undefined;
  /**
   * Edits of another transform, positioned on the same parse of the file (its async computeds,
   * plugins/async-computed): applied with the compiler's own, and after them where two start at one position
   */
  edits?: readonly SourceEdit[] | undefined;
}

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
 * A development build's check of the names a template called as signals without the type check's word (a
 * project without a tsconfig.json, a name typed `any`): one that has no `subscribe` as the template is bound
 * is not a signal, and its binding could not follow it. A name without a value passes: a branch that reads it
 * is not rendered. A production build drops the lines.
 */
const unsureGuards = (unsure: ReadonlySet<string>, owner: string): string =>
  [...unsure]
    .map((name) => {
      const message =
        `[thane] \`${name}()\` in \`${owner}\`'s template is not a signal, so its binding cannot follow it. ` +
        `Give \`${name}\` a type the build can read, or write \`computed(() => ${name}())\` and call that.`;
      return (
        `if ((typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) && ${name} != null && typeof ${name}.subscribe !== 'function') ` +
        `throw new Error(${JSON.stringify(message)});\n    `
      );
    })
    .join('');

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
    const compiled = transformComponent(plain === source ? file : createSourceFile(filePath, plain), names, options);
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

/** A component file as it is compiled: its one parse, its edits, and what its components share. */
interface FileCompilation {
  filePath: string;
  source: string;
  sourceFile: ts.SourceFile;
  /** Every change to the file, positioned on its one parse */
  edits: SourceEdit[];
  emit: EmitOptions;
  options: CompileOptions;
  /** The components the file's templates can call, and the fragments it imports */
  names: TemplateNames;
  /** The children and imported fragments found so far, which number the next one's variables */
  mountCount: number;
  /** Signals declared outside every component, with their initial values */
  moduleSignals: Map<string, string | number | boolean>;
  /** The next id. Ids are names inside the file: its components share one count. */
  nextId: number;
  /** What is wrong with its templates: one mistake does not keep the others from being said */
  errors: TemplateError[];
  /** The fragments the components' templates inlined, with the names that used them */
  inlined: Map<ts.TaggedTemplateExpression, Set<ts.Identifier>>;
}

/** What compiling one component contributes to its file */
interface CompiledComponent {
  statement: ts.VariableStatement;
  /** The static templates it declares, before its statement (they have no closure dependencies) */
  declarations: string;
  /** The runtime helpers it calls, its registration function first */
  helpers: string[];
  hasStyles: boolean;
  /** Its lists call Node's cloneNode and insertBefore */
  domPrototype: boolean;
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
    // Ids count from 0 and do not depend on where the file is
    nextId: 0,
    errors: [],
    inlined: new Map(),
  };
  const { edits, errors } = file;

  // Strip css tags. The text is known to be a stylesheet here, so this is where it is
  // minified and where class selectors that address a renamed component host are renamed.
  const ownCssTag = declaresOwnCssTag(sourceFile);
  const visitCss = (node: ts.Node) => {
    if (!ownCssTag && isCssTaggedTemplate(node)) {
      edits.push({
        start: node.getStart(sourceFile),
        end: node.getEnd(),
        replacement: compileCssTemplate(node, sourceFile, options),
      });
      return; // a css template nested in a substitution is compiled along with this one
    }
    ts.forEachChild(node, visitCss);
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
  const domPrototype = compiled.some((component) => component.domPrototype);
  const importsDomPrototype = domPrototype && (spec === 'thane' || spec.startsWith('thane/'));
  const hasStyles = compiled.some((component) => component.hasStyles);
  if (domPrototype && !importsDomPrototype) {
    const inOrder = [...compiled].sort((a, b) => a.statement.pos - b.statement.pos);
    const first = inOrder.find((component) => component.statement.parent === sourceFile) ?? inOrder[0]!;
    first.declarations += '\n  const { cloneNode: _cloneNode, insertBefore: _insertBefore } = Node.prototype;';
  }

  // A fragment whose every use was inlined is left empty, so that its markup is not shipped twice
  for (const [fragment, uses] of file.inlined) {
    const declaration = fragment.parent;
    if (!ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name)) continue;
    const at = fragment.template.getStart(sourceFile);
    if (edits.some((edit) => edit.start <= at && at < edit.end)) continue;
    if (referencesOf(sourceFile, declaration.name).every((reference) => uses.has(reference))) {
      edits.push({ start: at, end: fragment.getEnd(), replacement: '``' });
    }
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
    const used = new Set<string>(compiled.flatMap((component) => component.helpers));
    if (hasStyles) used.add(BIND_FN.ENABLE_STYLES);
    const requiredFunctions = [...used].sort((a, b) => importRank(a) - importRank(b));

    const newImport = generateUpdatedImport(filteredImport, requiredFunctions, importsDomPrototype, keepsSignals);
    edits.push({
      start: servicesImport.start,
      end: servicesImport.end,
      // Styles are switched on before a statement of the module runs: a `mount()` in the same file, which
      // sets the component up at once, finds them on
      replacement: hasStyles ? `${newImport}\n__enableComponentStyles();` : newImport,
    });
  }

  // Every other html template of the file is empty at run time: nothing reads a template as a value, and its
  // expressions (a child call among them) must not run
  const emptyTemplates = (node: ts.Node): void => {
    if (ts.isTaggedTemplateExpression(node) && isHtmlTemplate(node)) {
      const start = node.tag.getStart(sourceFile);
      const end = node.getEnd();
      if (!edits.some((edit) => edit.start < end && start < edit.end)) edits.push({ start, end, replacement: '``' });
      return;
    }
    ts.forEachChild(node, emptyTemplates);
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

/** A component's or an exported fragment's templates, compiled */
interface CompiledTemplates {
  /** The template as emitted, the last one when there are several ('' when there is none) */
  template: string;
  /** The static template declarations: `templateName`'s and its lists' */
  staticTemplateCode: string;
  /** The binding function's body */
  bindingsBody: string;
  /** The runtime helpers the binding code calls */
  helpers: Set<string>;
  /** The binding code reads the template's elements (`_ns`) */
  elementList: boolean;
  /** Its lists call Node's cloneNode and insertBefore */
  domPrototype: boolean;
  /** There is anything to bind: without it, no binding function is needed */
  hasAnyBindings: boolean;
}

/**
 * Compile templates: inline their fragments, process them, place their children's hosts and generate the
 * binding code. The template, when there
 * is one, is declared as `templateName`. For an exported fragment (`fragment`), the binding code places the
 * copy it binds (see generateInitBindingsFunction). `held` names the signals whose first value the template
 * holds and needs no write of (see held-signals.ts): a component's own template has them.
 */
const compileTemplatesOf = (
  file: FileCompilation,
  templates: readonly ts.TaggedTemplateExpression[],
  signalInitializers: Map<string, string | number | boolean>,
  templateName: string,
  fragment = false,
  slotProps: ReadonlySet<string> = new Set(),
  held: ReadonlySet<string> = new Set(),
): CompiledTemplates => {
  const { sourceFile, emit } = file;
  // The templates passed to children as props, each compiled here, in this scope, into the value the child mounts
  const slots: CompiledTemplates[] = [];
  const compileSlot = (template: ts.TaggedTemplateExpression): string => {
    const name = `${templateName}_s${slots.length}`;
    const slot = compileTemplates(file, [template], signalInitializers, name, true, slotProps);
    slots.push(slot);
    const params = slot.elementList ? '_ctx, _ns' : '_ctx';
    return slot.hasAnyBindings
      ? `{ t: ${name}, b: (${params}) => {\n  ${slot.bindingsBody.trim()}\n  } }`
      : `{ t: ${name} }`;
  };
  let allBindings: BindingInfo[] = [];
  let allConditionals: ConditionalBlock[] = [];
  let allWhenElseBlocks: WhenElseBlock[] = [];
  let allRepeatBlocks: RepeatBlock[] = [];
  let allEventBindings: EventBinding[] = [];
  let lastProcessedTemplateContent = '';
  let foreign: ForeignRoot | undefined;
  // The children and imported fragments, each given its placeholder as the text is read: a fragment used twice
  // brings its children twice, each a child of its own
  const scope: InlineScope = { sourceFile, inlined: file.inlined, file, mounts: [], slotProps, compileSlot };

  for (const node of templates) {
    let templateContent = extractAndInlineFragment(node, scope);

    // A fragment or a slot stands in a template of its own file, or of another: its first element says in what
    foreign = fragment ? foreignByName(templateContent) : undefined;
    const within = foreign && foreignElement(foreign);
    const result = processHtmlTemplateWithConditionals(templateContent, signalInitializers, file.nextId, within);
    templateContent = result.processedContent;
    allBindings = [...allBindings, ...result.bindings];
    allConditionals = [...allConditionals, ...result.conditionals];
    allWhenElseBlocks = [...allWhenElseBlocks, ...result.whenElseBlocks];
    allRepeatBlocks = [...allRepeatBlocks, ...result.repeatBlocks];
    allEventBindings = [...allEventBindings, ...result.eventBindings];
    file.nextId = result.nextId;

    lastProcessedTemplateContent = templateContent;
  }

  // The children: each keeps its index in the file, which names its variables
  const ownMounts = scope.mounts;

  // ── Partition child mounts by directive containment ──
  const directiveChildMounts = new Map<string, OwnMount[]>();
  const topLevelChildMounts: OwnMount[] = [];

  // A child is mounted by the innermost directive whose own template holds its placeholder: a
  // branch's initializer, or the row factory of a list, at any depth. The templates that
  // hold it are nested in one another (a pre-rendered branch is in its parent's too), and the walk
  // visits a block before the blocks inside it, so the last one found is the innermost. A child in
  // no directive is a top-level mount.
  //
  // A child's props are read when it mounts. Those that read the item or index of a list around the
  // directive that mounts it (an outer row, for a child in a row's branch or in an inner row) follow that
  // row's signal: the child gets the props for the row's new item (its own row's are given by the row's
  // update).
  //
  // Its props that read a signal are passed as getters (see child-props.ts), which is decided here, where the
  // rows around the child are known: a prop that reads a row is one the row's signal carries.
  const roots = { conditionals: allConditionals, whenElse: allWhenElseBlocks, repeats: allRepeatBlocks };
  const propsHelpers = new Set<string>();
  const passed = (
    child: { propsExpression: string; live?: LiveProp[]; remounts?: boolean },
    slots: readonly number[],
    rows: readonly RepeatBlock[],
    name: string,
  ): void => {
    const props = childProps(child.propsExpression, slots, rows, name);
    if (!props) return;
    child.propsExpression = props.props;
    if (props.live.length > 0) child.live = props.live;
    if (props.remounts) child.remounts = true;
    for (const helper of props.helpers) propsHelpers.add(helper);
  };
  for (const mount of ownMounts) {
    const marker = anchorMark(mount.cm.anchorId, '.');
    let owner: string | undefined;
    let ownRow: RepeatBlock | undefined;
    let around: readonly RepeatBlock[] = [];
    const found = (id: string, rows: readonly RepeatBlock[], row?: RepeatBlock): void => {
      owner = id;
      around = rows;
      ownRow = row;
    };
    walkDirectives(roots, {
      cond: (c, rows) => void (c.templateContent.includes(marker) && found(c.id, rows)),
      whenElse: (we, rows) =>
        void (we.thenTemplate.includes(marker)
          ? found(we.thenId, rows)
          : we.elseTemplate.includes(marker) && found(we.elseId, rows)),
      repeat: (rep, rows) => void (rep.itemTemplate.includes(marker) && found(rep.id, rows, rep)),
    });
    if (!mount.cm.fragment) {
      passed(mount.cm, mount.cm.slots ?? [], ownRow ? [...around, ownRow] : around, `_lv${mount.globalIndex}`);
    }
    const follows = followedRows(mount.cm.propsExpression, around, ownRow);
    if (follows.length > 0) mount.follows = follows;
    if (!owner) topLevelChildMounts.push(mount);
    else if (directiveChildMounts.has(owner)) directiveChildMounts.get(owner)!.push(mount);
    else directiveChildMounts.set(owner, [mount]);
  }

  // A ref in a branch of a list row would name one row's element (THANE016), as a ref in the row itself does
  const refsIn = (events: readonly EventBinding[] | undefined, rows: readonly RepeatBlock[]): void => {
    const ref = rows.length > 0 ? events?.find((e) => e.ref) : undefined;
    if (ref) throw refInRow(ref.handlerExpression);
  };
  walkDirectives(roots, {
    cond: (c, rows) => refsIn(c.nestedEventBindings, rows),
    whenElse: (we, rows) => refsIn([...(we.thenEventBindings ?? []), ...(we.elseEventBindings ?? [])], rows),
  });

  // A row that is a component call, in a list inside another's row
  walkDirectives(roots, {
    repeat: (rep, rows) => {
      if (!rep.componentRow) return;
      passed(rep.componentRow, [], [...rows, rep], `_lv_${rep.id}`);
      if (rows.length === 0) return;
      const follows = followedRows(rep.componentRow.propsExpression, rows, rep);
      if (follows.length > 0) rep.componentRow.follows = follows;
    },
  });

  // Each child's host goes into the template in place of its placeholder, where it fits
  const template = { template: lastProcessedTemplateContent };
  const childHosts = placeChildHosts(
    ownMounts.map(({ cm }) => cm),
    template,
    { conditionals: allConditionals, whenElse: allWhenElseBlocks, repeats: allRepeatBlocks },
    emit,
    foreign,
  );
  lastProcessedTemplateContent = template.template;
  const {
    code: bindingsBody,
    staticTemplates: repeatStaticTemplates,
    helpers,
    elementList,
    domPrototype,
  } = generateInitBindingsFunction(
    allBindings,
    allConditionals,
    allWhenElseBlocks,
    allRepeatBlocks,
    allEventBindings,
    emit,
    directiveChildMounts.size > 0 ? directiveChildMounts : undefined,
    topLevelChildMounts,
    lastProcessedTemplateContent,
    childHosts,
    fragment,
    held,
    foreign,
  );

  let staticTemplateCode = '';
  if (lastProcessedTemplateContent) {
    staticTemplateCode = generateStaticTemplate(lastProcessedTemplateContent, templateName, foreign, helpers);
  }

  if (repeatStaticTemplates.length > 0) {
    staticTemplateCode += '\n' + repeatStaticTemplates.join('\n');
  }

  const hasAnyBindings =
    allBindings.length > 0 ||
    allConditionals.length > 0 ||
    allWhenElseBlocks.length > 0 ||
    allRepeatBlocks.length > 0 ||
    allEventBindings.length > 0 ||
    ownMounts.length > 0;

  // The slots' static templates go with this template's, and their helpers with its own
  return {
    template: lastProcessedTemplateContent,
    staticTemplateCode: [staticTemplateCode, ...slots.map((slot) => slot.staticTemplateCode)].join('\n'),
    bindingsBody,
    helpers: new Set<string>([...helpers, ...propsHelpers, ...slots.flatMap((slot) => [...slot.helpers])]),
    elementList,
    domPrototype: domPrototype || slots.some((slot) => slot.domPrototype),
    hasAnyBindings,
  };
};

/**
 * compileTemplatesOf, with a template error that has no place of its own located in these templates: where
 * the text it is about is written, or else at the start of the template.
 */
const compileTemplates = (...args: Parameters<typeof compileTemplatesOf>): CompiledTemplates => {
  try {
    return compileTemplatesOf(...args);
  } catch (error) {
    const [{ sourceFile }, templates] = args;
    const last = templates[templates.length - 1];
    if (error instanceof TemplateError && last) {
      const text = last.getText(sourceFile);
      // Errors about the same text are about each place it is written in, in their order
      const from = new Map<string, number>();
      for (const one of error.all()) {
        if (one.position !== undefined) continue;
        const written = one.near ? text.indexOf(one.near, from.get(one.near)) : -1;
        if (one.near && written >= 0) from.set(one.near, written + one.near.length);
        one.at(last.getStart(sourceFile) + Math.max(written, 0));
      }
    }
    throw error;
  }
};

/**
 * Compile one component: its templates, its binding code in its return object, the registration
 * name (and a derived selector) at its call, and its template, `templateName`, as the call's last
 * argument. The edits go into the file's list; the static templates are returned, for the file to
 * place before the component's statement.
 */
const compileComponent = (
  file: FileCompilation,
  component: ComponentDeclaration,
  templateName: string,
): CompiledComponent => {
  const { source, sourceFile, edits, options } = file;
  const { call: dcCall, statement, selector } = component;

  // The name the selector is emitted under: its own, or the short name planned for this build.
  const emittedSelector = options.selectorMap?.get(selector) ?? selector;

  const setupArg = getSetupFunction(dcCall);
  // The initial values of the signals the templates can read: the component's own, over the module's
  const signalInitializers = setupArg
    ? findSignalInitializers(
        ts.isBlock(setupArg.body) ? setupArg.body.statements : [],
        file.moduleSignals,
        setupArg.parameters,
      )
    : file.moduleSignals;
  // The signal detector resolves a template's calls in the component's scope
  const scope = setupArg ? templateScopeOf(sourceFile, setupArg, typesOf(options, file.filePath)) : undefined;
  setTemplateScope(scope);
  // Every return object's template is compiled; the last object is the component's: it
  // decides the features, loses its dead properties and receives the binding function.
  const returnObjects = setupArg ? findReturnObjects(setupArg) : [];
  const returnObj = returnObjects[returnObjects.length - 1];
  // A setup that returns its template alone: the template is the component's, and the returned value its object
  const returnedTemplate = setupArg && !returnObj ? findReturnedTemplate(setupArg) : undefined;
  const htmlTemplates = returnedTemplate
    ? [
        {
          node: returnedTemplate,
          templateStart: returnedTemplate.getStart(sourceFile),
          templateEnd: returnedTemplate.getEnd(),
        },
      ]
    : setupArg
      ? findHtmlTemplates(sourceFile, returnObjects)
      : [];

  // The setup's signals that still hold their declared value when the bindings start, where the template holds
  // that value: a binding does not write it again. `thane dev` gives a signal the value it had before a hot
  // update, so there every first write stays.
  const held = new Set<string>();
  if (setupArg && options.hotModule === undefined && htmlTemplates.length === 1) {
    for (const name of signalsHeldAtBind(setupArg, htmlTemplates[0]!.node, returnObj)) {
      const value = signalInitializers.get(name);
      if (value !== undefined && initialValueMarkup(value)) held.add(name);
    }
  }

  // htmlTemplates is empty without a setup function
  const compiled = compileTemplates(
    file,
    htmlTemplates.map((templateInfo) => templateInfo.node),
    signalInitializers,
    templateName,
    false,
    slotPropsOf(dcCall, sourceFile),
    held,
  );
  if (scope?.unsure.size)
    compiled.bindingsBody = unsureGuards(scope.unsure, component.name) + compiled.bindingsBody.trim();
  // A binding that reads a prop subscribes to what the parent handed over for the props to follow
  if (scope?.followsProps()) {
    compiled.bindingsBody = `const ${PROPS} = ${BIND_FN.PROPS_FOLLOWED}(_ctx.props);\n    ${compiled.bindingsBody.trim()}`;
    compiled.helpers.add(BIND_FN.PROPS_FOLLOWED);
  }
  if (!returnedTemplate) {
    for (const templateInfo of htmlTemplates) {
      edits.push({ start: templateInfo.templateStart, end: templateInfo.templateEnd, replacement: '``' });
    }
  }

  // Styles and non-empty lifecycle hooks, read once from the component's return object.
  // They decide the styles import and call, and the registration function: the lean variant when
  // the component has no styles and no lifecycle hooks, so the bundler can tree-shake the styles
  // subsystem entirely for style-free apps.
  // The full variant also when the setup may create what the component owns (createsOwned): it disposes them
  const { hasStyles, hasLifecycle } = detectFeatures(returnObj);
  const owns = !!setupArg && createsOwned(setupArg);
  const registerFnName =
    hasStyles || hasLifecycle || owns ? BIND_FN.REGISTER_COMPONENT : BIND_FN.REGISTER_COMPONENT_LEAN;

  // A template that reads one of the binding code's own names would read the compiler's value (THANE012)
  if (setupArg) checkBindingNames(setupArg, compiled.bindingsBody);

  // The binding function goes into the component's return object
  const injectBindings = compiled.hasAnyBindings && returnObj !== undefined;
  const injectReturnedBindings = compiled.hasAnyBindings && returnedTemplate !== undefined;

  // `defineComponent<…>(` becomes the registration call, and the selector goes in as its first argument. A
  // page's own first argument, its route's pattern, is for the types: the selector is written over it. So it is
  // over a selector written in a component's call, which the lint rule reports (THANE409)
  const pattern = component.page ? dcCall.arguments[0] : writtenSelector(dcCall);
  edits.push({
    start: dcCall.expression.getStart(sourceFile),
    end: pattern ? pattern.getEnd() : dcCall.arguments.pos,
    replacement: `${registerFnName}('${emittedSelector}'` + (pattern ? '' : ', '),
  });

  if (returnObj) {
    // Dead properties leave the return object. A removed `template: html\`…\`` takes the
    // template's own edit with it.
    for (const removal of deadPropertyRemovals(source, sourceFile, returnObj, !!compiled.template)) {
      for (let i = edits.length - 1; i >= 0; i--) {
        if (edits[i]!.start >= removal.start && edits[i]!.end <= removal.end) edits.splice(i, 1);
      }
      edits.push(removal);
    }
    // The binding function becomes the object's first property. It is listed after the
    // removals: applyEdits applies edits that start at one position in list order, each in front
    // of the text already there, so it lands before a removal that starts at the same `{`.
    if (injectBindings) {
      const at = returnObj.getStart(sourceFile) + 1;
      // The registration factory passes the template's elements when the code reaches them by position
      const params = compiled.elementList ? '_ctx, _ns' : '_ctx';
      edits.push({
        start: at,
        end: at,
        replacement: `\n  __b: (${params}) => {\n  ${compiled.bindingsBody.trim()}\n  },`,
      });
    }
  }

  // A returned template becomes the object the setup returns, with the binding function in it
  if (returnedTemplate) {
    const params = compiled.elementList ? '_ctx, _ns' : '_ctx';
    edits.push({
      start: returnedTemplate.getStart(sourceFile),
      end: returnedTemplate.getEnd(),
      replacement: injectReturnedBindings
        ? `({\n  __b: (${params}) => {\n  ${compiled.bindingsBody.trim()}\n  },\n})`
        : '({})',
    });
  }

  // The compiled template is the registration call's last argument: after the last one written, so that a
  // trailing comma stays one
  if (compiled.template) {
    const last = dcCall.arguments[dcCall.arguments.length - 1];
    const at = last ? last.getEnd() : dcCall.getEnd() - 1;
    edits.push({ start: at, end: at, replacement: `, ${templateName}` });
  }

  return {
    statement,
    declarations: compiled.staticTemplateCode,
    helpers: [registerFnName, ...compiled.helpers],
    hasStyles,
    domPrototype: compiled.domPrototype,
  };
};

/** Where a static template is declared: `__tpl_b0 = __T(` */
const MADE_TEMPLATE = new RegExp(` = (${BIND_FN.TEMPLATE}|${BIND_FN.FOREIGN_TEMPLATE})\\(`, 'g');

/**
 * Compile an exported fragment into the value another module's template mounts (see runtime/fragment.ts):
 * `{ t, b }`, its static template, `templateName`, and the function that binds a copy of it, closed over
 * the module. Its static templates are marked pure, so a fragment no module uses is dropped.
 */
const compileFragment = (
  file: FileCompilation,
  fragment: FragmentDeclaration,
  templateName: string,
): CompiledComponent => {
  const { sourceFile, edits } = file;
  // The signal detector resolves the template's calls in the module's scope
  const scope = templateScopeOf(sourceFile, undefined, typesOf(file.options, file.filePath));
  setTemplateScope(scope);
  const compiled = compileTemplates(file, [fragment.template], file.moduleSignals, templateName, true);
  if (scope.unsure.size)
    compiled.bindingsBody = unsureGuards(scope.unsure, fragment.name) + compiled.bindingsBody.trim();
  const params = compiled.elementList ? '_ctx, _ns' : '_ctx';
  edits.push({
    start: fragment.template.getStart(sourceFile),
    end: fragment.template.getEnd(),
    replacement: compiled.hasAnyBindings
      ? `{ t: ${templateName}, b: (${params}) => {\n  ${compiled.bindingsBody.trim()}\n  } }`
      : `{ t: ${templateName} }`,
  });
  return {
    statement: fragment.statement,
    declarations: compiled.staticTemplateCode.replace(MADE_TEMPLATE, ' = /* @__PURE__ */ $1('),
    helpers: [...compiled.helpers],
    hasStyles: false,
    domPrototype: compiled.domPrototype,
  };
};
