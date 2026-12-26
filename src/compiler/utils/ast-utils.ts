/** Helpers for working with the TypeScript AST. */

import * as ts from 'typescript/ast';
import { parseExpression } from '../typescript.js';
import type { ComponentDefinition, FragmentDefinition } from '../types.js';
import { FN } from './constants.js';
import { withoutComments } from './template-markup.js';
import { HOT_RUNTIME_HELPER } from '../../contracts/index.js';

// ============================================================================
// What Changes Nothing of a Value
// ============================================================================

/** Parentheses, `!`, `as`, `satisfies` and `<T>`, which a value passes through as it is */
const isWrapper = (
  node: ts.Node,
): node is
  ts.ParenthesizedExpression | ts.NonNullExpression | ts.AsExpression | ts.SatisfiesExpression | ts.TypeAssertion =>
  ts.isParenthesizedExpression(node) ||
  ts.isNonNullExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isTypeAssertion(node);

/** The value inside its wrappers: `x` of `(x as T)!` */
export const bare = (node: ts.Expression): ts.Expression => {
  while (isWrapper(node)) node = node.expression;
  return node;
};

/** The same, outwards: the whole expression that `node` is the value of */
export const wrapped = (node: ts.Expression): ts.Expression => {
  while (isWrapper(node.parent)) node = node.parent;
  return node;
};

/** Whether an expression names a function that is there, alone or as a member: `save`, `menu.close`, not `menu?.close` */
export const isReference = (node: ts.Expression): boolean =>
  ts.isIdentifier(node) ||
  node.kind === ts.SyntaxKind.ThisKeyword ||
  (ts.isPropertyAccessExpression(node) && !node.questionDotToken && isReference(node.expression));

/** A function written where it is given: `async (signal) => …`, `async function () { … }` */
export type WrittenFunction = ts.ArrowFunction | ts.FunctionExpression;
export const isWrittenFunction = (node: ts.Node): node is WrittenFunction =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node);

export const isAsync = (fn: ts.Node): boolean =>
  ts.isFunctionLike(fn) &&
  ts.canHaveModifiers(fn) &&
  !!fn.getModifiers()?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword);

/** What a function gives, as it is written: its body, or the value of each of its own `return`s, in source order */
export const valuesReturned = ({
  body,
}: WrittenFunction | ts.MethodDeclaration | ts.FunctionDeclaration): ts.Expression[] => {
  if (!body) return [];
  if (!ts.isBlock(body)) return [body];
  const found: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node)) return;
    if (ts.isReturnStatement(node) && node.expression) found.push(node.expression);
    node.forEachChild(visit);
  };
  body.forEachChild(visit);
  return found;
};

/** Whether a node is a choice between two values with `&&`, `||` or `??` */
export const isLogical = (node: ts.Node): node is ts.BinaryExpression =>
  ts.isBinaryExpression(node) &&
  (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
    node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
    node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken);

/** The expression inside any number of parentheses: `(({ … }))` gives the object literal */
export const unwrapParens = (node: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
};

// ============================================================================
// Function Call Detection
// ============================================================================

/** Whether a node is a call of a function by its name: `when(…)` */
export const isFunctionCall = (node: ts.Node | undefined, name: string): node is ts.CallExpression =>
  !!node && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name;

export const isSignalCall = (node: ts.CallExpression): boolean => {
  return isFunctionCall(node, FN.SIGNAL);
};

/**
 * Whether `node` is `computed(async …)`: an async computed as a file writes one, its function written in the
 * call. What the syntax says, for where there is no type to ask.
 */
export const isAsyncComputedCall = (node: ts.Expression | undefined): boolean => {
  const given = isFunctionCall(node, FN.COMPUTED) ? node.arguments[0] : undefined;
  const fn = given && bare(given);
  return !!fn && isWrittenFunction(fn) && isAsync(fn);
};

/**
 * Whether a `when()` that is given an async computed is written in a branch that is off the page on every run of
 * that computed, by its `loading()` in the condition: `when(user.loading(), A, when(user, ready, { failed }))`.
 * Nothing of the computed is on screen while it loads there, so a run that fails has nothing to leave on screen,
 * and shows `failed` whatever it read. Anywhere else `ready` stays through the run, and through one that read
 * the same thing again and failed: in `when(user.loading() && !user(), A, …)` too, which is A on the first run only.
 */
export const underOwnLoading = (call: ts.CallExpression): boolean => {
  const value = call.arguments[0];
  if (!value) return false;
  const compact = (node: ts.Node): string => node.getText().replace(/\s+/g, '');
  const loading = `${compact(value)}.loading()`;
  /** What a condition is while `loading()` is true, whatever else it reads; undefined where the rest decides */
  const during = (condition: ts.Expression): boolean | undefined => {
    if (ts.isParenthesizedExpression(condition)) return during(condition.expression);
    if (ts.isPrefixUnaryExpression(condition) && condition.operator === ts.SyntaxKind.ExclamationToken) {
      const operand = during(condition.operand);
      return operand === undefined ? undefined : !operand;
    }
    if (!ts.isBinaryExpression(condition)) return compact(condition) === loading || undefined;
    const { kind } = condition.operatorToken;
    if (kind !== ts.SyntaxKind.AmpersandAmpersandToken && kind !== ts.SyntaxKind.BarBarToken) return undefined;
    // One side that is `false` decides an `&&`, and one that is `true` an `||`
    const decides = kind === ts.SyntaxKind.BarBarToken;
    const sides = [during(condition.left), during(condition.right)];
    if (sides.includes(decides)) return decides;
    return sides.includes(undefined) ? undefined : !decides;
  };
  for (
    let inner: ts.Node = call, outer: ts.Node | undefined = call.parent;
    outer;
    inner = outer, outer = outer.parent
  ) {
    if (!ts.isCallExpression(outer) || !isFunctionCall(outer, FN.WHEN)) continue;
    const [condition, shown, otherwise] = outer.arguments;
    if ((inner === shown && during(condition!) === false) || (inner === otherwise && during(condition!) === true)) {
      return true;
    }
  }
  return false;
};

/** The `const name = signal(…)` declarations among `statements` (not nested ones): each name with its call */
export const constSignalDeclarations = (
  statements: readonly ts.Statement[],
): { name: string; call: ts.CallExpression }[] =>
  statements.flatMap((statement) =>
    ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const
      ? statement.declarationList.declarations.flatMap(({ name, initializer }) =>
          ts.isIdentifier(name) && initializer && ts.isCallExpression(initializer) && isSignalCall(initializer)
            ? [{ name: name.text, call: initializer }]
            : [],
        )
      : [],
  );

/**
 * `thane dev`: the edits that wrap a signal's call as `__hotSignal(signal(…), 'name')`, or with the module key
 * too for one at a module's top level (runtime/hot.ts)
 */
export const hotSignalEdits = (
  sourceFile: ts.SourceFile,
  call: ts.CallExpression,
  name: string,
  module?: string,
): { start: number; end: number; replacement: string }[] => {
  const names = [name, ...(module === undefined ? [] : [module])].map((text) => JSON.stringify(text));
  const start = call.getStart(sourceFile);
  return [
    { start, end: start, replacement: `${HOT_RUNTIME_HELPER.SIGNAL}(` },
    { start: call.getEnd(), end: call.getEnd(), replacement: `, ${names.join(', ')})` },
  ];
};

/** A page's definition: `definePage('/users/:id', …)` */
export const isDefinePageCall = (node: ts.CallExpression): boolean => isFunctionCall(node, FN.DEFINE_PAGE);

/** What loads a page's data before it shows: `definePage('/users/:id', load, ({ data }) => …)` */
export const pageLoad = (call: ts.CallExpression): ts.Expression | undefined =>
  isDefinePageCall(call) && call.arguments.length > 2 ? call.arguments[1] : undefined;

/** A component's definition, a page's among them: `defineComponent(…)` or `definePage(…)` */
export const isDefineComponentCall = (node: ts.CallExpression): boolean => {
  return isFunctionCall(node, FN.DEFINE_COMPONENT) || isDefinePageCall(node);
};

/**
 * Convert PascalCase to kebab-case for auto-derived selectors.
 * Example: 'MyCounter' → 'my-counter', 'TodoItem' → 'todo-item'
 */
export const pascalToKebab = (name: string): string => {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
};

// ============================================================================
// Signal Detection
// ============================================================================

/**
 * Extract static value from an expression if possible
 * Used for signal initializers and compile-time evaluation
 */
const extractStaticValue = (arg: ts.Expression): string | number | boolean | null => {
  if (ts.isStringLiteral(arg)) return arg.text;
  if (ts.isNumericLiteral(arg)) return Number(arg.text);
  if (arg.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (arg.kind === ts.SyntaxKind.FalseKeyword) return false;

  // Simple string concatenation: "a" + "b"
  if (ts.isBinaryExpression(arg) && arg.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = extractStaticValue(arg.left);
    const right = extractStaticValue(arg.right);
    if (typeof left === 'string' && typeof right === 'string') {
      return left + right;
    }
  }
  return null;
};

/**
 * The setup function of a `defineComponent(…)` or `definePage(…)` call: the first argument of a component
 * (`defineComponent(() => …)`), and the second of a page, after its route's pattern
 * (`definePage('/users/:id', () => …)`), or the third of one that loads data
 * (`definePage('/users/:id', load, ({ data }) => …)`). The second also where a component's call starts with a
 * selector, which a lint rule reports (THANE409): the rest of the file is still read. Undefined when that argument
 * is missing or is not an arrow function or function expression.
 */
export const getSetupFunction = (call: ts.CallExpression): WrittenFunction | undefined => {
  const arg = call.arguments[pageLoad(call) ? 2 : isDefinePageCall(call) || writtenSelector(call) ? 1 : 0];
  return arg && isWrittenFunction(arg) ? arg : undefined;
};

/** The name of a property of an object literal, as the source writes it; undefined for a computed one and a spread */
export const propertyName = (property: ts.ObjectLiteralElementLike): string | undefined => {
  const name = ts.isSpreadAssignment(property) ? undefined : property.name;
  return name && (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name))
    ? name.text
    : undefined;
};

/** The name in `{ name }`, which is always an identifier: TypeScript types it as any property's name */
export const shorthandName = (property: ts.ShorthandPropertyAssignment): ts.Identifier =>
  property.name as ts.Identifier;

/** A template literal's text, or one part of it between two `${…}`, as the source writes it: `\n` is two characters */
export const rawText = (part: ts.TemplateLiteralLikeNode | ts.NoSubstitutionTemplateLiteral): string =>
  ts.isNoSubstitutionTemplateLiteral(part) ? part.getText().slice(1, -1) : part.rawText;

/** The names a declaration's name declares: one, or those a pattern takes out of a value */
export const boundNames = (name: ts.BindingName): ts.Identifier[] =>
  ts.isIdentifier(name) ? [name] : name.elements.flatMap((element) => (element.name ? boundNames(element.name) : []));

/** The names that code declares, at any depth */
const namesDeclared = (node: ts.Node): Set<string> => {
  const names = new Set<string>();
  const visit = (at: ts.Node): void => {
    if (ts.isVariableDeclaration(at)) for (const { text } of boundNames(at.name)) names.add(text);
    if ((ts.isFunctionDeclaration(at) || ts.isClassDeclaration(at)) && at.name) names.add(at.name.text);
    at.forEachChild(visit);
  };
  visit(node);
  return names;
};

/**
 * The first values of the signals a template can name, where they are literals: those the statements of a
 * scope declare (`const count = signal(0)`), over those of the scope around it, `outer`. A template's static
 * text holds them.
 *
 * A name is resolved as the template resolves it. One that this scope declares again is this scope's: it has
 * its literal here, or no first value at all (a computed, a parameter, a signal made from a prop), and never
 * the outer signal's. A declaration inside a function or a block of the scope is not one a template of the
 * scope can name, so it is not read.
 */
export const findSignalInitializers = (
  statements: Iterable<ts.Statement>,
  outer?: ReadonlyMap<string, string | number | boolean>,
  parameters: Iterable<ts.ParameterDeclaration> = [],
): Map<string, string | number | boolean> => {
  const initializers = new Map(outer);
  for (const parameter of parameters) for (const name of boundNames(parameter.name)) initializers.delete(name.text);

  for (const statement of statements) {
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
      initializers.delete(statement.name.text);
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      for (const declared of boundNames(name)) initializers.delete(declared.text);
      if (!ts.isIdentifier(name) || !initializer || !ts.isCallExpression(initializer)) continue;
      const first = isSignalCall(initializer) ? initializer.arguments[0] : undefined;
      const value = first ? extractStaticValue(first) : null;
      if (value !== null) initializers.set(name.text, value);
    }
  }
  return initializers;
};

// ============================================================================
// Template Detection
// ============================================================================

/** Whether a node is a template literal with one of these tags: `css`…`` */
export const isTaggedWith = (
  node: ts.Node,
  tags: readonly string[],
): node is ts.TaggedTemplateExpression & { readonly tag: ts.Identifier } =>
  ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && tags.includes(node.tag.text);

export const isHtmlTemplate = (node: ts.Node | undefined): node is ts.TaggedTemplateExpression =>
  !!node && isTaggedWith(node, [FN.HTML]);

/** Whether a file holds a template with this tag, at any depth */
export const holdsTemplate = (sourceFile: ts.SourceFile, tag: string): boolean => {
  const visit = (node: ts.Node): boolean =>
    isTaggedWith(node, [tag]) || !!node.forEachChild((c) => visit(c) || undefined);
  return sourceFile.text.includes(tag) && visit(sourceFile);
};

// ============================================================================
// Component Registration
// ============================================================================

/** A component declaration: `const Name = defineComponent(…)` or `const Name = definePage(…)`, exported or not. */
export interface ComponentDeclaration {
  /** The name the component is declared under */
  name: string;
  exported: boolean;
  call: ts.CallExpression;
  statement: ts.VariableStatement;
  /** The selector, derived from the name: `TodoItem` is `todo-item` */
  selector: string;
  /** Declared with `definePage`: the call's first argument is its route's pattern */
  page: boolean;
}

/**
 * Every component declaration in a file, in source order: each `const Name = defineComponent(…)` at any
 * depth, one declared inside another's setup function too, and each page, `const Name = definePage(…)`. The
 * selector is derived from the name it is declared under: `TodoItem` is `todo-item`.
 */
export const findComponentDeclarations = (sourceFile: ts.SourceFile): ComponentDeclaration[] => {
  const declarations: ComponentDeclaration[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isVariableStatement(node)) {
      const exported = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
      for (const decl of node.declarationList.declarations) {
        const call = decl.initializer;
        if (!ts.isIdentifier(decl.name) || !call || !ts.isCallExpression(call) || !isDefineComponentCall(call))
          continue;
        declarations.push({
          name: decl.name.text,
          exported,
          call,
          statement: node,
          selector: pascalToKebab(decl.name.text),
          page: isDefinePageCall(call),
        });
      }
    }
    node.forEachChild(visit);
  };

  visit(sourceFile);
  return declarations;
};

/** A selector written as the first argument of a `defineComponent` call, which takes none (THANE409) */
export const writtenSelector = (call: ts.CallExpression): ts.StringLiteralLikeNode | undefined => {
  const first = call.arguments[0];
  return !isDefinePageCall(call) && first && ts.isStringLiteralLikeNode(first) ? first : undefined;
};

/** A name that derives a selector, when there is one: `ui-card` is derived from `UiCard` */
const nameForSelector = (selector: string): string | undefined => {
  const name = selector
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  return /^[A-Z][A-Za-z0-9]*$/.test(name) && pascalToKebab(name) === selector ? name : undefined;
};

/** What a diagnostic says of a component declared as `name` with a selector written in its call, and its fix */
export const writtenSelectorWords = (name: string, selector: string): [message: string, fix: string] => {
  const derived = pascalToKebab(name);
  const message = `\`defineComponent\` takes no selector: the selector of \`${name}\` is \`${derived}\`, derived from its name.`;
  if (derived === selector) return [message, `Take \`'${selector}'\` out: the name gives the same selector.`];
  const named = nameForSelector(selector);
  return [
    message,
    named
      ? `Take \`'${selector}'\` out, and to keep that selector declare the component as \`${named}\`.`
      : `Take \`'${selector}'\` out, and give the component the name its selector should come from.`,
  ];
};

/** The components a file declares: the ones it exports, and the ones only its own templates can call. */
export const extractComponentDefinitions = (sourceFile: ts.SourceFile, filePath: string): ComponentDefinition[] =>
  findComponentDeclarations(sourceFile).map(({ name, selector, exported }) => ({ name, selector, filePath, exported }));

/** An exported fragment: `export const Name = html\`…\`` at the top level of a module. */
export interface FragmentDeclaration {
  name: string;
  template: ts.TaggedTemplateExpression;
  statement: ts.VariableStatement;
}

/** The fragments a module exports, in source order: other files' templates can use them. */
export const findExportedFragments = (sourceFile: ts.SourceFile): FragmentDeclaration[] => {
  const fragments: FragmentDeclaration[] = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if (!statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    // A template declared with `let` or `var` is no fragment: it is THANE403, which its module's build reports
    if (!(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const decl of statement.declarationList.declarations) {
      const init = decl.initializer && bare(decl.initializer);
      if (ts.isIdentifier(decl.name) && isHtmlTemplate(init)) {
        fragments.push({ name: decl.name.text, template: init, statement });
      }
    }
  }
  return fragments;
};

/** The fragments a file exports, for the files that import them */
export const extractFragmentDefinitions = (sourceFile: ts.SourceFile, filePath: string): FragmentDefinition[] =>
  findExportedFragments(sourceFile).map(({ name, template }) => ({
    name,
    filePath,
    exported: true,
    staticText: ts.isNoSubstitutionTemplateLiteral(template.template)
      ? withoutComments(rawText(template.template))
      : null,
  }));

// ============================================================================
// Utility Functions
// ============================================================================

export const toCamelCase = (str: string): string => {
  return str.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
};

// ============================================================================
// AST-based Expression Utilities
// ============================================================================

/**
 * `expr` with each reference to the variable `name` replaced by `replacement`. A string, a property
 * name or a property access is not a reference. Everything else keeps its text: printed again, an
 * html`` template inside would read `html \`…\``, which the template parser takes for markup. A
 * function inside that declares its own `name` shadows it there, as in JavaScript. With `read`, a
 * call of `name` without arguments (`name()`, a signal read) is replaced whole by it instead.
 */
export const replaceReferences = (expr: string, name: string, replacement: string, read?: string): string => {
  const sf = parseExpression(expr);
  const edits: [start: number, end: number, text: string][] = [];
  const binds = (n: ts.BindingName): boolean => boundNames(n).some((bound) => bound.text === name);
  const visit = (node: ts.Node): void => {
    if (ts.isSignatureDeclaration(node) && node.parameters.some((p) => binds(p.name))) return;
    if (ts.isShorthandPropertyAssignment(node) && shorthandName(node).text === name) {
      // `{ name }` keeps its key: `{ name: replacement }`
      edits.push([node.name.end, node.name.end, `: ${replacement}`]);
      return;
    }
    if (
      read !== undefined &&
      ts.isCallExpression(node) &&
      node.arguments.length === 0 &&
      !node.questionDotToken &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === name
    ) {
      edits.push([node.getStart(sf), node.end, read]);
      return;
    }
    if (ts.isIdentifier(node) && node.text === name && !isPropertyName(node)) {
      edits.push([node.getStart(sf), node.end, replacement]);
    }
    node.forEachChild(visit);
  };
  visit(sf);
  let out = `(${expr})`;
  for (const [start, end, text] of edits.reverse()) out = out.slice(0, start) + text + out.slice(end);
  return out.slice(1, -1);
};

/** Whether some node of an expression passes `test` */
const someNode = (expression: string, test: (node: ts.Node) => boolean): boolean => {
  const visit = (node: ts.Node): boolean => test(node) || !!node.forEachChild((child) => visit(child) || undefined);
  return visit(parseExpression(expression));
};

/** Whether an expression reads the variable `name`: a property of that name is not it */
export const expressionReferencesIdentifier = (expression: string, name: string): boolean =>
  someNode(expression, (node) => ts.isIdentifier(node) && node.text === name && !isPropertyName(node));

/** Whether an expression calls `name` itself (`name()`): a method called `name`, or a method of `name`, is not it. */
export const expressionCallsIdentifier = (expression: string, name: string): boolean =>
  someNode(expression, (node) => {
    const callee = ts.isCallExpression(node) ? unwrapParens(node.expression) : undefined;
    return !!callee && ts.isIdentifier(callee) && callee.text === name;
  });

/**
 * Whether an expression gives a value that is never `null` or `undefined`, as far as its own text tells: text, a
 * template, a number, a `+`, a conditional of two such values, or a `??` or `||` that ends in one. Anything else
 * (a call, a read of a property) is taken as one that can.
 */
export const expressionIsNeverNullish = (expression: string): boolean => {
  const parsed = parseWholeExpression(expression);
  if (!parsed) return false;
  const never = (node: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(node)) return never(node.expression);
    if (ts.isStringLiteralLikeNode(node) || ts.isTemplateExpression(node) || ts.isNumericLiteral(node)) return true;
    if (ts.isConditionalExpression(node)) return never(node.whenTrue) && never(node.whenFalse);
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.PlusToken) return true;
      if (operator === ts.SyntaxKind.QuestionQuestionToken || operator === ts.SyntaxKind.BarBarToken)
        return never(node.right);
    }
    return false;
  };
  return never(parsed.node);
};

/** The expression `expression` is, parentheses removed, and its source file; null when it is not one expression. */
const parseWholeExpression = (expression: string): { node: ts.Expression; sf: ts.SourceFile } | null => {
  const sf = parseExpression(expression);
  const statement = sf.statements.length === 1 ? sf.statements[0] : undefined;
  if (!statement || !ts.isExpressionStatement(statement)) return null;
  return { node: unwrapParens(statement.expression), sf };
};

/** A parameter of an arrow function, as written */
export interface ArrowParameter {
  text: string;
  /** Its name, when it is a name and nothing else: no pattern, type, default value, `...` or `?` */
  name?: string;
  /** The first property an object pattern takes out: `id` of `{ id, name }` */
  property?: string;
}

/**
 * Parse an arrow function expression and return its parameter list and body.
 * Uses TS AST to correctly handle destructuring, defaults, and nested parens.
 * Returns null if the expression is not an arrow function, including one that only
 * contains an arrow, such as a call with an arrow argument.
 */
export const parseArrowFunction = (
  expression: string,
): {
  params: string;
  parameters: ArrowParameter[];
  body: string;
  isBlockBody: boolean;
  isAsync: boolean;
  /** The names that its body declares */
  declares: ReadonlySet<string>;
} | null => {
  const parsed = parseWholeExpression(expression);
  if (!parsed || !ts.isArrowFunction(parsed.node)) return null;
  const { node, sf } = parsed;
  const parameters = node.parameters.map((p): ArrowParameter => {
    const parameter: ArrowParameter = { text: p.getText(sf) };
    if (ts.isIdentifier(p.name) && !p.type && !p.initializer && !p.dotDotDotToken && !p.questionToken) {
      parameter.name = p.name.text;
    }
    const first = ts.isObjectBindingPattern(p.name) ? p.name.elements[0] : undefined;
    const key = first && (first.propertyName ?? first.name);
    if (key && ts.isIdentifier(key) && !first.dotDotDotToken) parameter.property = key.text;
    return parameter;
  });
  return {
    params: parameters.map((p) => p.text).join(', '),
    parameters,
    body: node.body.getText(sf),
    isBlockBody: ts.isBlock(node.body),
    isAsync: !!node.modifiers?.length,
    declares: namesDeclared(node.body),
  };
};

/** What an event attribute's expression is: a function written there, one that it names, or code to run on the event */
export const handlerKind = (expression: string): 'function' | 'reference' | 'code' => {
  const node = parseWholeExpression(expression)?.node;
  if (!node) return 'code';
  return isWrittenFunction(node) ? 'function' : isReference(node) ? 'reference' : 'code';
};

/**
 * How a setup's code names its props: the name it takes them out of its context under (`({ props })`), or the
 * name of the context itself (`(ctx) => … ctx.props`)
 */
export const propsNames = (setup?: ts.FunctionLikeDeclaration): { props?: string; context?: string } => {
  const parameter = setup?.parameters[0]?.name;
  if (!parameter) return {};
  if (ts.isIdentifier(parameter)) return { context: parameter.text };
  if (!ts.isObjectBindingPattern(parameter)) return {};
  for (const element of parameter.elements) {
    const key = element.propertyName ?? element.name;
    if (key && ts.isIdentifier(key) && key.text === 'props' && element.name && ts.isIdentifier(element.name)) {
      return { props: element.name.text };
    }
  }
  return {};
};

/** Whether an identifier names a property: one that is read (`a.name`), or a key of an object or a pattern */
export const isPropertyName = (node: ts.Identifier): boolean => {
  const parent = node.parent;
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  return (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent)) &&
    parent.name === node
  );
};

/** Whether an identifier names a property or declares a name, and so is no read of a variable */
export const isNameOnly = (node: ts.Identifier): boolean => {
  const parent = node.parent;
  return (
    isPropertyName(node) ||
    ((ts.isVariableDeclaration(parent) ||
      ts.isParameterDeclaration(parent) ||
      ts.isBindingElement(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isEnumDeclaration(parent)) &&
      parent.name === node)
  );
};
