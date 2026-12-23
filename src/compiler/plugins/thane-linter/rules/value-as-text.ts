/**
 * THANE433 — value-as-text
 *
 * A value in a template is `${…}`. Written in another framework's form it is text, and the page shows the braces;
 * markup in a string is text too, and the page shows its tags:
 *
 *   html`<p>{name()}</p>`                                            // ❌ JSX's and Svelte's
 *   html`<p title="{{ name }}">…</p>`                                // ❌ Vue's and Angular's
 *   html`<p>\${name()}</p>`                                          // ❌ an escaped `$`
 *   html`{#if open()}<p>…</p>{/if}`                                  // ❌ a block of Svelte's, or Angular's `@if (…) {`
 *   html`<ul>${items().map((i) => `<li>${i}</li>`).join('')}</ul>`   // ❌ markup in a string
 *   html`<button onclick="save()">…</button>`                        // ❌ a script of the page, which has no `save`
 *
 *   html`<p title=${name()}>${name()}</p>`                           // ✅
 *
 * Braces are ordinary text, so a pair is reported only when what is in it starts with a name the file declares, and
 * reads as an expression: `{name}` where there is a `name`, and not `{ "a": 1 }`. What stands in a `<code>`, a
 * `<pre>`, a `<script>`, a `<style>` or a `<textarea>` is meant to be shown, or is no markup, and is left alone.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, createDiagnostic, snippet } from '../../../errors.js';
import { FN } from '../../../utils/constants.js';
import { MarkupReader } from '../../../utils/template-markup.js';
import { bare } from './async-utils.js';
import { isTaggedWith } from './lint-utils.js';

/** The elements whose text is shown as written, or is no text of the page */
const VERBATIM = /<(\/?)(code|pre|script|style|textarea|kbd|samp)\b/gi;

/** `{name…}`, `{{ name… }}` and `\${name…}`, with the name and what follows it */
const BRACES = /(\\\$)?\{(\{?)\s*([A-Za-z_$][\w$]*)([^{}]*)\}\}?/g;
/** What makes the text after a name an expression of it: nothing, a member, a call, an operator, a filter */
const EXPRESSION = /^\s*(?:$|[.([?!]|\|\|?|&&|===?|!==?|[-+*/%<>]\s)/;
/** The start of a block of Svelte's or Angular's, with the word that names it */
const BLOCK = /\{[#@](if|each|await|key|html|snippet|render)\b[^{}]*\}|@(if|for|switch)\s*\(/g;
/** An attribute that holds a script, and the function its text starts with */
const SCRIPT = /\son[a-z]+\s*=\s*(?:"\s*|'\s*)?([A-Za-z_$][\w$]*)\s*\(/gi;

/**
 * Every name the file declares, at any depth: its imports, variables, parameters, functions and classes. Each with
 * whether it is declared as a signal, whose value is read with a call.
 */
const declaredNames = (sourceFile: ts.SourceFile): Map<string, boolean> => {
  const names = new Map<string, boolean>();
  const add = (name: ts.BindingName | undefined, signal = false): void => {
    if (!name) return;
    if (ts.isIdentifier(name)) names.set(name.text, signal);
    else for (const element of name.elements) if (!ts.isOmittedExpression(element)) add(element.name);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) {
      const made = node.initializer && bare(node.initializer);
      const by = made && ts.isCallExpression(made) && ts.isIdentifier(made.expression) ? made.expression.text : '';
      add(node.name, by === 'signal' || by === 'computed' || by === FN.LINKED);
    } else if (ts.isParameter(node)) add(node.name);
    else if (ts.isImportSpecifier(node) || ts.isImportClause(node) || ts.isNamespaceImport(node)) add(node.name);
    else if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node))
      add(node.name);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return names;
};

/** The strings an expression can be: itself, the two of a ternary, the right of `&&`, and a joined list's rows */
const stringsOf = (expression: ts.Expression): ts.Expression[] => {
  const node = bare(expression);
  if (ts.isConditionalExpression(node)) return [...stringsOf(node.whenTrue), ...stringsOf(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return [...stringsOf(node.left), ...stringsOf(node.right)];
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { name, expression: of } = node.expression;
    if (name.text === 'join') return stringsOf(of);
    const row = name.text === 'map' && node.arguments[0] ? bare(node.arguments[0]) : undefined;
    return row && ts.isArrowFunction(row) && !ts.isBlock(row.body) ? stringsOf(row.body) : [];
  }
  return ts.isStringLiteralLike(node) || ts.isTemplateExpression(node) ? [node] : [];
};

const MARKUP = /^\s*<([a-z][\w-]*)(?=[\s>/])[^]*>/i;

const check = (sourceFile: ts.SourceFile, filePath: string): Diagnostic[] => {
  const diagnostics: Diagnostic[] = [];
  let names: Map<string, boolean> | undefined;
  const report = (at: number, message: string, fix: string): void => {
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(at);
    const location = { file: filePath, line: line + 1, column: character + 1 };
    diagnostics.push(createDiagnostic('error', ErrorCode.VALUE_AS_TEXT, message, fix, location));
  };

  const checkText = (text: string, start: number, verbatim: (at: number) => boolean): void => {
    const each = (pattern: RegExp, found: (match: RegExpExecArray, at: number) => void): void => {
      for (const match of text.matchAll(pattern)) if (!verbatim(match.index)) found(match, start + match.index);
    };
    const declared = (): Map<string, boolean> => (names ??= declaredNames(sourceFile));
    each(BRACES, ([whole, , , name, rest], at) => {
      if (!EXPRESSION.test(rest!) || !declared().has(name!)) return;
      const read = declared().get(name!) && !/^\s*\(/.test(rest!) ? '()' : '';
      const value = `\${${snippet(name! + read + rest!.replace(/\|(?!\|).*/, ''), 40).trim()}}`;
      report(
        at,
        `\`${snippet(whole, 40)}\` is text here, and the page shows it with its braces.`,
        `Write \`${value}\`.`,
      );
    });
    each(BLOCK, ([whole, svelte, angular], at) => {
      const list = svelte === 'each' || angular === 'for';
      report(
        at,
        `\`${snippet(whole, 40)}\` is a block of another framework, and text here.`,
        list
          ? "Write a list as `${repeat(items(), (item) => html`<li>…</li>`, { key: 'id' })}`."
          : 'Write a conditional as `${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}`.',
      );
    });
    each(SCRIPT, ([whole, name], at) => {
      if (!declared().has(name!)) return;
      const event = /on([a-z]+)/i.exec(whole)![1]!.toLowerCase();
      report(
        at + 1,
        `\`on${event}="${snippet(name!, 24)}(…)"\` runs as a script of the page, which has no \`${snippet(name!, 24)}\`.`,
        `Write \`@${event}=\${${snippet(name!, 24)}}\`.`,
      );
    });
  };

  const checkTemplate = (template: ts.TemplateLiteral): void => {
    const chunks = ts.isTemplateExpression(template)
      ? [template.head, ...template.templateSpans.map((span) => span.literal)]
      : [template];
    /** How deep the text stands in elements that show their text as written */
    let depth = 0;
    const markup = new MarkupReader();
    chunks.forEach((chunk, index) => {
      const start = chunk.getStart(sourceFile) + 1;
      const last = index === chunks.length - 1;
      const text = sourceFile.text.slice(start, chunk.end - (last ? 1 : 2));
      const turns = [...text.matchAll(VERBATIM)].map((match) => ({ at: match.index, by: match[1] ? -1 : 1 }));
      const before = depth;
      checkText(text, start, (at) => turns.reduce((sum, turn) => (turn.at < at ? sum + turn.by : sum), before) > 0);
      depth = Math.max(
        0,
        turns.reduce((sum, turn) => sum + turn.by, before),
      );
      markup.read(text);
      const value = ts.isTemplateExpression(template) ? template.templateSpans[index]?.expression : undefined;
      if (!value || markup.place !== 'content' || depth > 0) return;
      for (const written of stringsOf(value)) {
        const source = sourceFile.text.slice(written.getStart(sourceFile) + 1, written.end - 1);
        if (!MARKUP.test(source)) continue;
        const list = ts.isCallExpression(bare(value));
        report(
          written.getStart(sourceFile),
          `\`${snippet(written.getText(sourceFile), 48)}\` is markup in a string: the page shows it as text, with its tags.`,
          list
            ? 'Make each row a template: `${repeat(items(), (item) => html`<li>${item.name}</li>`)}`.'
            : 'Make it a template: `${when(open(), html`<p>Open</p>`)}` for one that is there or not.',
        );
      }
    });
  };

  const visit = (node: ts.Node): void => {
    if (isTaggedWith(node, [FN.HTML])) checkTemplate(node.template);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return diagnostics;
};

export const valueAsText: LintRuleDefinition = {
  meta: {
    code: ErrorCode.VALUE_AS_TEXT,
    name: 'value-as-text',
    severity: 'error',
    description: 'A value in a template is `${…}`: braces of another framework and markup in a string are text.',
  },
  check,
};
