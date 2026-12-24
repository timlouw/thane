/** What a lint rule is, and the helpers the rules share. */

import * as ts from 'typescript/ast';
import type { Diagnostic, DiagnosticSeverity } from '../../../types.js';
import { createDiagnostic } from '../../../errors.js';
import {
  bare,
  isAsyncComputedCall,
  isDefineComponentCall,
  isDefinePageCall,
  isWrittenFunction,
} from '../../../utils/ast-utils.js';
import { UNTYPED, type CalleeKind, type CalleeKinds, type DeclaredFunction } from '../../../utils/callee-kinds.js';
import { FN } from '../../../utils/constants.js';
import { constValue, declarationKeyword, declarationOf, valueOf } from '../../../utils/scope.js';
import { MarkupReader, type MarkupPlace } from '../../../utils/template-markup.js';

/** 1-based line and column of a position, or of a node's first token (after comments and whitespace). */
export const locate = (sourceFile: ts.SourceFile, at: ts.Node | number): { line: number; column: number } => {
  const position = typeof at === 'number' ? at : at.getStart(sourceFile);
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(position);
  return { line: line + 1, column: character + 1 };
};

/** A file as a rule reads it */
export interface LintedFile {
  sourceFile: ts.SourceFile;
  filePath: string;
  /** What the build's type check knows of the file: nothing in a project without a tsconfig.json */
  types: CalleeKinds;
  /** What a callee or a name is: by its type, and where the type check has no answer by its declaration in the file */
  kindOf: (node: ts.Expression) => CalleeKind;
  /** A node as its file writes it: one of another file too, which the type check gives (calledFunctions) */
  text: (node: ts.Node) => string;
}

/** A lint rule: its code, its own severity, and what it finds in a file */
export interface LintRule {
  code: string;
  severity: DiagnosticSeverity;
  /** The linter always passes `types`; a rule run on its own, as a test does, may leave it out */
  check: (sourceFile: ts.SourceFile, filePath: string, types?: CalleeKinds) => Diagnostic[];
}

/**
 * A rule that `run` is the whole of: it reads the file it is given, and calls `report(at, message, fix)` with
 * what is wrong at a node, or at a position, and what to write instead.
 */
export const lintRule = (
  code: string,
  severity: DiagnosticSeverity,
  run: (file: LintedFile & { report: (at: ts.Node | number, message: string, fix: string) => void }) => void,
): LintRule => ({
  code,
  severity,
  check(sourceFile, filePath, types = UNTYPED) {
    const diagnostics: Diagnostic[] = [];
    run({
      sourceFile,
      filePath,
      types,
      kindOf: kindsIn(sourceFile, filePath, types),
      text: (node) => node.getText(),
      report: (at, message, fix) =>
        void diagnostics.push(
          createDiagnostic(severity, code, message, fix, { file: filePath, ...locate(sourceFile, at) }),
        ),
    });
    return diagnostics;
  },
});

/**
 * What `id`, a read of a name, is when the file declares it as a signal: the nearest declaration of the name is
 * `const name = signal(…)`, `linked(…)` or `computed(…)`, and `computed(async …)` is an async computed. A
 * parameter, any other declaration, and an import (a store's signal is one) are not: the type check knows what a
 * lint cannot see.
 */
export const declaredSignal = (id: ts.Identifier): 'signal' | 'readonly-signal' | 'async-computed' | undefined => {
  const value = valueOf(id);
  const call = value && bare(value);
  if (!call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return undefined;
  if (isAsyncComputedCall(call)) return 'async-computed';
  const factory = call.expression.text;
  // A linked signal is a signal: it is written like one
  if (factory === FN.SIGNAL || factory === FN.LINKED) return 'signal';
  return factory === FN.COMPUTED ? 'readonly-signal' : undefined;
};

/** `kindOf` of a file (LintedFile) */
export const kindsIn =
  (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds) =>
  (node: ts.Expression): CalleeKind => {
    const kind = types.kindAt(filePath, node.getStart(sourceFile), node.end);
    if (kind !== 'unknown') return kind;
    const name = bare(node);
    return (ts.isIdentifier(name) && declaredSignal(name)) || kind;
  };

/**
 * The function a call of `id` runs, when the file declares it in a scope around the call: `function name() {…}`,
 * or `const name = () => …` (or a function expression).
 */
export const declaredFunction = (id: ts.Identifier): DeclaredFunction | undefined => {
  const declaration = declarationOf(id)?.by;
  if (declaration && ts.isFunctionDeclaration(declaration)) return declaration.body ? declaration : undefined;
  const held = constValue(id);
  return held && isWrittenFunction(held) ? held : undefined;
};

/**
 * The function that a call of `id` works its value out with, as the file declares it: a function's own, or the one
 * a `computed()` is given.
 */
export const derivationOf = (id: ts.Identifier): DeclaredFunction | undefined => {
  const held = constValue(id);
  if (!held || !ts.isCallExpression(held)) return declaredFunction(id);
  const given = held.arguments[0] && bare(held.arguments[0]);
  return ts.isIdentifier(held.expression) && held.expression.text === FN.COMPUTED && given && isWrittenFunction(given)
    ? given
    : undefined;
};

/** The variables a statement declares with `let`, `var` or `using`, with that keyword: what the compiler reads is a `const` */
export const reassignable = (node: ts.Node): { declaration: ts.VariableDeclaration; keyword: string }[] => {
  if (!ts.isVariableStatement(node)) return [];
  const keyword = declarationKeyword(node.declarationList);
  return keyword === 'const' ? [] : node.declarationList.declarations.map((declaration) => ({ declaration, keyword }));
};

/** What a node writes: the left side of an assignment, or what `++` and `--` count */
export const assignedBy = (node: ts.Node): ts.Expression | undefined => {
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    return operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment
      ? node.left
      : undefined;
  }
  return (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
    ? node.operand
    : undefined;
};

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
