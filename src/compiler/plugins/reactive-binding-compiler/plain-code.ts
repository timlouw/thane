/**
 * A component file with the code in its templates made plain for the compiler, which reads a template's
 * expressions as text: brackets and quotes there open and close something, so none may stand in a comment or in a
 * regular expression. Every character keeps its place, so a position in the plain file is one in the file as it
 * is written.
 */

import * as ts from 'typescript/ast';
import { isHtmlTemplate } from '../../utils/ast-utils.js';
import { unwrapParens } from '../../utils/component-ast.js';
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

/** A template, or a call of a directive, which stands in parentheses for the layout alone */
const isMarkup = (node: ts.Expression): boolean =>
  ts.isTaggedTemplateExpression(node)
    ? isHtmlTemplate(node)
    : ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      (node.expression.text === FN.WHEN || node.expression.text === FN.REPEAT);

/**
 * The text of a file whose templates' code has no comments, no parentheses around a template, and no character of
 * a regular expression that a scanner stops at. It is as long as the file, line for line.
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
    if (ts.isParenthesizedExpression(node) && isMarkup(unwrapParens(node))) {
      // `return (` with the template on the next line: without its parenthesis the line would end the statement
      const keepsLine = ts.isReturnStatement(node.parent) ? /[\s\S]/g : undefined;
      blank(node.getStart(sourceFile), node.expression.getStart(sourceFile), keepsLine);
      blank(node.end - 1, node.end);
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
    if (ts.isTaggedTemplateExpression(node) && isHtmlTemplate(node) && ts.isTemplateExpression(node.template)) {
      // Division is all a `/` can be beside a comment, a regular expression and markup's own: most have none
      const { templateSpans } = node.template;
      if (templateSpans.some((span) => /[/(]/.test(span.expression.getFullText(sourceFile)))) visitCode(node.template);
      return;
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);

  if (edits.length === 0) return text;
  // A parenthesis and the space after it can both be one edit's and another's: each writes the same spaces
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
