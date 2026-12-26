/**
 * A component file with the code in its templates made plain for the compiler, which reads a template's
 * expressions as text: brackets and quotes there open and close something, so none may stand in a comment or in a
 * regular expression, and a directive is known by its name and the bracket right after it. Every token that stays
 * keeps its place but that bracket, so a position in the plain file is one in the file as it is written.
 */

import * as ts from 'typescript/ast';
import { bare, isFunctionCall, isHtmlTemplate, isWrittenFunction } from '../../utils/ast-utils.js';
import { FN } from '../../utils/constants.js';

/** What a scanner of text reads as opening, closing or separating code */
const SCANNED = '\'"`{}()[],';
/** Each of them in a regular expression, while the file is compiled: a noncharacter, which no source holds */
const FIRST = 0xfdd0;
const MASKED = new RegExp(`[\\u{${FIRST.toString(16)}}-\\u{${(FIRST + SCANNED.length - 1).toString(16)}}]`, 'gu');

const mask = (regex: string): string =>
  regex.replace(/['"`{}()[\],]/g, (char) => String.fromCharCode(FIRST + SCANNED.indexOf(char)));

/** Text of a plain file as it is written: the regular expressions in it get their characters back */
export const asWritten = (text: string): string => text.replace(MASKED, (char) => SCANNED[char.charCodeAt(0) - FIRST]!);

/** A call of a directive */
const isDirective = (node: ts.Node): node is ts.CallExpression =>
  isFunctionCall(node, FN.WHEN) || isFunctionCall(node, FN.REPEAT);

/** Where an expression is given alone, so that parentheses around it, and a type written on it, are for the reader */
const givesAlone = (parent: ts.Node, node: ts.Node): boolean =>
  ts.isTemplateSpan(parent) ||
  ts.isPropertyAssignment(parent) ||
  ts.isArrowFunction(parent) ||
  ts.isReturnStatement(parent) ||
  (ts.isCallExpression(parent) && parent.expression !== node);

/** What means the same without them there: not `(a, b)`, and an object as an arrow function's value would be its body */
const standsAlone = (value: ts.Expression, parent: ts.Node): boolean =>
  ts.isCallExpression(value) ||
  ts.isIdentifier(value) ||
  ts.isPropertyAccessExpression(value) ||
  ts.isStringLiteralLikeNode(value) ||
  isWrittenFunction(value) ||
  (ts.isObjectLiteralExpression(value) && !ts.isArrowFunction(parent));

/**
 * The value inside the parentheses and the types around it (`(x)`, `x as T`, `x satisfies T`, `x!`), where they
 * change nothing: around a template or a directive, and around what is given alone. `(a + b) * c` keeps its own.
 */
const plainValue = (node: ts.Node): ts.Expression | undefined => {
  const value = bare(node as ts.Expression);
  // The outermost of several takes them all
  if (value === node || bare(node.parent as ts.Expression) !== node.parent) return undefined;
  const isPlain =
    isHtmlTemplate(value) || isDirective(value) || (givesAlone(node.parent, node) && standsAlone(value, node.parent));
  return isPlain ? value : undefined;
};

/**
 * The text of a file whose templates' code has no comments, no parentheses and no type around what is given alone,
 * no type and no space between a directive's name and its bracket, and no character of a regular expression that a
 * scanner stops at. It is as long as the file, line for line.
 */
export const plainTemplates = (sourceFile: ts.SourceFile): string => {
  const { text } = sourceFile;
  const edits: { start: number; end: number; text: string }[] = [];
  const blank = (start: number, end: number, spaces = /[^\s]/g): void => {
    const was = text.slice(start, end);
    const now = was.replace(spaces, ' ');
    if (now !== was) edits.push({ start, end, text: now });
  };

  /** The code of a `${…}`, token by token: what stands before a token is space and comments */
  const visitCode = (node: ts.Node): void => {
    if (ts.isJSDoc(node)) return;
    const value = plainValue(node);
    if (value) {
      // `return (` with the template on the next line: without its parenthesis the line would end the statement
      const keepsLine = ts.isReturnStatement(node.parent) ? /[\s\S]/g : undefined;
      blank(node.getStart(sourceFile), value.getStart(sourceFile), keepsLine);
      blank(value.end, node.end);
    }
    if (isDirective(node)) {
      // `repeat<Item>(` and `when (`: the bracket goes to the name, and what stood between them after it
      const start = node.expression.end;
      const between = text.slice(start, node.arguments.pos - 1);
      if (between) edits.push({ start, end: node.arguments.pos, text: `(${between.replace(/[^\s]/g, ' ')}` });
    }
    const children = node.getChildren(sourceFile);
    if (children.length > 0) return children.forEach(visitCode);
    const start = node.getStart(sourceFile);
    if (node.pos < start) blank(node.pos, start);
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
      edits.push({ start, end: node.end, text: mask(text.slice(start, node.end)) });
    }
  };

  const visit = (node: ts.Node): void => {
    if (isHtmlTemplate(node) && ts.isTemplateExpression(node.template)) {
      // A name or a member alone, as most of a row's are, has nothing to make plain
      const { templateSpans } = node.template;
      const isBare = /^\s*[\w$.]+\s*$/;
      if (templateSpans.some((span) => !isBare.test(span.expression.getFullText(sourceFile)))) visitCode(node.template);
      return;
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);

  if (edits.length === 0) return text;
  // What one edit takes whole holds others' comments and spaces, and is the longer of those that start together
  edits.sort((a, b) => a.start - b.start || b.end - a.end);
  let out = '';
  let last = 0;
  for (const edit of edits) {
    if (edit.end <= last) continue;
    const skip = Math.max(0, last - edit.start);
    out += text.slice(last, edit.start + skip) + edit.text.slice(skip);
    last = edit.end;
  }
  return out + text.slice(last);
};
