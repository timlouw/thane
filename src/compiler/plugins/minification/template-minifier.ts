/**
 * Text minifiers for the page's HTML and for CSS (a `css` template, a `.css` import). Emitted JavaScript is never
 * passed through them.
 */

import { applyEdits } from '../../utils/source-editor.js';
import { withoutComments } from '../../utils/template-markup.js';
import { staticMarkup, whitespaceEdits } from '../../utils/template-text.js';

/** Stands for the `$` of a page's own `${` while it is read as markup: a noncharacter, which no page holds */
const DOLLAR = '\ufdef';

/**
 * A page (`index.html`) without its comments, and with its whitespace and its tags as a compiled template has them
 * (utils/template-text.ts). A template needs none of this: it is compiled that way.
 */
export const minifyHTML = (page: string): string => {
  const html = withoutComments(page.replaceAll('${', `${DOLLAR}{`));
  return staticMarkup(applyEdits(html, whitespaceEdits(html, 'trim'))).replaceAll(DOLLAR, '$');
};

const NO_SPACE_AFTER = new Set(['{', '}', ';', ',', ':', '(']);
const NO_SPACE_BEFORE = new Set(['{', '}', ';', ',', ')']);
const COMBINATORS = new Set(['>', '+', '~']);

/**
 * Minify CSS in one pass: comments go, runs of whitespace collapse, and a space is dropped
 * only where CSS never needs it. Two spaces are significant and kept:
 *   - around `+`, `-`, `>` inside parentheses (`calc(100% + 1px)` is invalid without them);
 *   - before a `:` (`.a :hover` is a descendant selector, `.a:hover` is not).
 * Quoted strings are copied verbatim.
 */
export const minifyCSS = (css: string): string => {
  let out = '';
  let parenDepth = 0;
  let pendingSpace = false;
  const length = css.length;

  const emit = (text: string): void => {
    const next = text[0]!;
    const prev = out[out.length - 1];
    if (pendingSpace && prev !== undefined) {
      const droppable =
        NO_SPACE_AFTER.has(prev) ||
        NO_SPACE_BEFORE.has(next) ||
        (parenDepth === 0 && (COMBINATORS.has(prev) || COMBINATORS.has(next)));
      if (!droppable) out += ' ';
    }
    pendingSpace = false;
    // the last declaration of a block does not need its semicolon
    if (next === '}' && out.endsWith(';')) out = out.slice(0, -1);
    out += text;
  };

  for (let i = 0; i < length; i++) {
    const ch = css[i]!;

    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? length : end + 1;
      pendingSpace = true;
      continue;
    }

    if (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r' || ch === '\f') {
      pendingSpace = true;
      continue;
    }

    if (ch === '"' || ch === "'") {
      let end = i + 1;
      while (end < length && css[end] !== ch) {
        if (css[end] === '\\') end++;
        end++;
      }
      emit(css.slice(i, end + 1));
      i = end;
      continue;
    }

    emit(ch);
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
  }

  return out;
};
