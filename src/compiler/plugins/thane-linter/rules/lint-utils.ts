/** Helpers shared by the lint rules. */

import ts from 'typescript';
import type { Diagnostic, DiagnosticSeverity } from '../../../types.js';
import { createDiagnostic } from '../../../errors.js';
import { isAsyncComputedCall, isDefineComponentCall, isDefinePageCall } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { MarkupReader, type MarkupPlace } from '../../../utils/template-markup.js';

/** 1-based line and column of a node's first token (after comments and whitespace). */
export const locate = (sourceFile: ts.SourceFile, node: ts.Node): { line: number; column: number } => {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return { line: line + 1, column: character + 1 };
};

/** Records a diagnostic located at `node`: what is wrong there, and what to write instead. */
export type Report = (node: ts.Node, message: string, fix: string) => void;

/**
 * The diagnostics of one rule run, and `report`, which adds one with the rule's code and severity,
 * located in `filePath` at the node's first token.
 */
export const createReporter = (
  sourceFile: ts.SourceFile,
  filePath: string,
  code: string,
  severity: DiagnosticSeverity,
): { diagnostics: Diagnostic[]; report: Report } => {
  const diagnostics: Diagnostic[] = [];
  const report: Report = (node, message, fix) => {
    diagnostics.push(createDiagnostic(severity, code, message, fix, { file: filePath, ...locate(sourceFile, node) }));
  };
  return { diagnostics, report };
};

/** Whether a declaration's name (or one of the names it destructures) is `name` */
const bindsName = (binding: ts.BindingName, name: string): boolean =>
  ts.isIdentifier(binding)
    ? binding.text === name
    : binding.elements.some((element) => !ts.isOmittedExpression(element) && bindsName(element.name, name));

const unwrapInitializer = (node: ts.Expression | undefined): ts.Expression | undefined => {
  while (
    node &&
    (ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node))
  ) {
    node = node.expression;
  }
  return node;
};

/** What a file declares as a signal: `signal(…)`, `computed(…)`, or `computed(async …)` */
type DeclaredSignal = 'signal' | 'computed' | 'async-computed';

/** What the statements of one scope declare under `name`: a signal, a computed, something else, or nothing */
const declaredIn = (statements: readonly ts.Statement[], name: string): DeclaredSignal | 'other' | undefined => {
  for (const statement of statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!bindsName(declaration.name, name)) continue;
        const init = unwrapInitializer(declaration.initializer);
        const factory =
          ts.isIdentifier(declaration.name) && init && ts.isCallExpression(init) && ts.isIdentifier(init.expression)
            ? init.expression.text
            : undefined;
        if (isAsyncComputedCall(init)) return 'async-computed';
        // A linked signal is a signal: it is written like one
        if (factory === FN.LINKED) return 'signal';
        return factory === 'signal' || factory === 'computed' ? factory : 'other';
      }
    } else if (
      (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
      statement.name?.text === name
    ) {
      return 'other';
    } else if (ts.isImportDeclaration(statement) && statement.importClause) {
      const clause = statement.importClause;
      const named = clause.namedBindings;
      if (
        clause.name?.text === name ||
        (named && ts.isNamespaceImport(named) && named.name.text === name) ||
        (named && ts.isNamedImports(named) && named.elements.some((element) => element.name.text === name))
      ) {
        return 'other';
      }
    }
  }
  return undefined;
};

/**
 * What `id`, a read of a name, is when the file declares it as a signal: the nearest declaration of the name,
 * through the scopes around the read, is `const name = signal(…)` or `computed(…)`, and `computed(async …)` is
 * an async computed. A parameter, any other declaration, and an import (a store's signal is one) are not: the
 * type check knows what a lint cannot see.
 */
export const declaredSignal = (id: ts.Identifier): DeclaredSignal | undefined => {
  const name = id.text;
  for (let node: ts.Node = id.parent; ; node = node.parent) {
    if (ts.isFunctionLike(node) && node.parameters.some((parameter) => bindsName(parameter.name, name))) {
      return undefined;
    }
    if (
      (ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isForStatement(node)) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.initializer) &&
      node.initializer.declarations.some((declaration) => bindsName(declaration.name, name))
    ) {
      return undefined;
    }
    if (ts.isCatchClause(node) && node.variableDeclaration && bindsName(node.variableDeclaration.name, name)) {
      return undefined;
    }
    if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node)) {
      const declared = declaredIn(node.statements, name);
      if (declared) return declared === 'other' ? undefined : declared;
    }
    if (ts.isSourceFile(node)) return undefined;
  }
};

/** A function the file writes out: a declaration, or what a `const` holds */
export type DeclaredFunction = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

/**
 * The function a call of `id` runs, when the file declares it in a scope around the call: `function name() {…}`,
 * or `const name = () => …` (or a function expression). A parameter, a `let`, an import and any other
 * declaration are not: what they hold is not known here.
 */
export const declaredFunction = (id: ts.Identifier): DeclaredFunction | undefined => {
  const name = id.text;
  for (let node: ts.Node = id.parent; ; node = node.parent) {
    if (ts.isFunctionLike(node) && node.parameters.some((parameter) => bindsName(parameter.name, name))) {
      return undefined;
    }
    if (
      (ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isForStatement(node)) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.initializer) &&
      node.initializer.declarations.some((declaration) => bindsName(declaration.name, name))
    ) {
      return undefined;
    }
    if (ts.isCatchClause(node) && node.variableDeclaration && bindsName(node.variableDeclaration.name, name)) {
      return undefined;
    }
    if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node)) {
      for (const statement of node.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) {
          return statement.body ? statement : undefined;
        }
        if (ts.isVariableStatement(statement)) {
          const declaration = statement.declarationList.declarations.find((d) => bindsName(d.name, name));
          if (!declaration) continue;
          const init = unwrapInitializer(declaration.initializer);
          const held =
            declarationKeyword(statement.declarationList) === 'const' &&
            ts.isIdentifier(declaration.name) &&
            init &&
            (ts.isArrowFunction(init) || ts.isFunctionExpression(init));
          return held ? (init as ts.ArrowFunction | ts.FunctionExpression) : undefined;
        }
        if (declaredIn([statement], name)) return undefined;
      }
    }
    if (ts.isSourceFile(node)) return undefined;
  }
};

/** Whether `id`, a read of a name, reads a signal or a computed the file declares (see declaredSignal) */
export const readsDeclaredSignal = (id: ts.Identifier): boolean => declaredSignal(id) !== undefined;

/** A `${…}` of an html template: its expression, and the template text before it */
export interface TemplateSlot {
  expression: ts.Expression;
  /** The literal text just before the `${` */
  before: string;
  /** Where it stands: in content, alone in a tag, or in an attribute's value */
  place: MarkupPlace;
}

/** The `${…}` slots of an html template, without those of markup that is commented out */
export const slotsOf = (template: ts.TaggedTemplateExpression): TemplateSlot[] => {
  const literal = template.template;
  if (!ts.isTemplateExpression(literal)) return [];
  const reader = new MarkupReader();
  return literal.templateSpans.flatMap((span, i) => {
    const before = i === 0 ? literal.head.text : literal.templateSpans[i - 1]!.literal.text;
    reader.read(before);
    const { place } = reader;
    return place === 'comment' ? [] : [{ expression: span.expression, before, place }];
  });
};

/** The event a slot handles, when the text before it is an event attribute (`@click=`, `@keydown.enter="`) */
export const eventOfSlot = (slot: TemplateSlot): string | undefined =>
  /@([\w:-]+)(?:\.[\w-]+)*=["']?$/.exec(slot.before)?.[1];

/** Tags of the templates the compiler resolves at compile time. */
export const TEMPLATE_TAGS: readonly string[] = [FN.HTML, FN.CSS];

/**
 * A `defineComponent(…)` call whose callee is the plain identifier (not `lib.defineComponent`), or a page's
 * `definePage(…)`.
 */
export const isDefineComponentExpr = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && isDefineComponentCall(node);

/** How a message names what a definition declares, and the function it is written with */
export const definitionWords = (call: ts.CallExpression): { kind: string; fn: string; example: string } =>
  isDefinePageCall(call)
    ? { kind: 'page', fn: 'definePage', example: 'UserPage' }
    : { kind: 'component', fn: 'defineComponent', example: 'MyComponent' };

/** A tagged template whose tag is a plain identifier in `names` (html`…`, not lib.html`…`). */
export const isTaggedWith = (
  node: ts.Node,
  names: readonly string[],
): node is ts.TaggedTemplateExpression & { readonly tag: ts.Identifier } =>
  ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && names.includes(node.tag.text);

/**
 * The keyword a declaration list is reported as: 'const' when the Const flag is set (`await using`
 * included), 'let', 'using', otherwise 'var'.
 */
export const declarationKeyword = (list: ts.VariableDeclarationList): 'const' | 'let' | 'var' | 'using' =>
  list.flags & ts.NodeFlags.Const
    ? 'const'
    : list.flags & ts.NodeFlags.Let
      ? 'let'
      : list.flags & ts.NodeFlags.Using
        ? 'using'
        : 'var';
