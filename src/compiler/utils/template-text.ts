/**
 * A template's text as the page gets it: its whitespace, and its tags with what the bindings write left out.
 *
 * What of the author's layout the page keeps is one rule for every template (a
 * component's, a branch's, a row's, a fragment's), in development and production builds, applied to the text as it
 * is written:
 *
 * - Whitespace with a line break is the layout of the file, and goes, where it is between two of an element, a
 *   `when()`, a list and a component, and at the start and the end of what an element holds. So does any
 *   whitespace at the start and the end of a component's and a row's template, and around a `${…}` that is all an
 *   element holds.
 * - Every other run of it is one space: in text, beside a value, and between two of anything on one line.
 * - What a browser does not collapse is no whitespace here: a no-break space, and everything in `<pre>`,
 *   `<textarea>`, `<script>`, `<style>` and an attribute's value.
 */

import { templateExpressionEnd, isEscaped } from './html-parser/binding-detection.js';

/** Replaces the characters from `start` to `end` */
export interface WhitespaceEdit {
  start: number;
  end: number;
  replacement: string;
}

type Token = {
  /** `value`: a `${…}` shown as text. `block`: one that places markup, or the placeholder of a component */
  kind: 'open' | 'close' | 'alone' | 'comment' | 'value' | 'block' | 'text';
  start: number;
  end: number;
  name: string;
};

const SPACE = /[ \t\n\r\f]/;
const SPACES = /[ \t\n\r\f]+/g;
const ALL_SPACE = /^[ \t\n\r\f]*$/;
const LINE_BREAK = /[\n\r]/;
const DIRECTIVE = /^\$\{\s*(?:when|repeat)\s*\(/;
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
/** Elements whose content is no markup */
const RAW = /^(?:script|style|textarea)$/;

/** Where the tag that starts at `start` ends, after its `>`: quotes and `${…}` in it are passed over */
const tagEnd = (html: string, start: number): number => {
  let quote = '';
  let afterEquals = false;
  for (let i = start + 1; i < html.length; i++) {
    const char = html[i]!;
    if (char === '$' && html[i + 1] === '{' && !isEscaped(html, i)) {
      const end = templateExpressionEnd(html, i);
      if (end === -1) return html.length;
      i = end - 1;
      afterEquals = false;
    } else if (quote) {
      if (char === quote) quote = '';
    } else if (char === '>') return i + 1;
    else if (afterEquals && (char === '"' || char === "'")) quote = char;
    if (!SPACE.test(char)) afterEquals = char === '=' && !quote;
  }
  return html.length;
};

/**
 * The template as tags, comments, `${…}`s and text. An element whose content is no markup is one token, and with
 * `whole` a `<pre>` is, whose whitespace is the author's
 */
const tokensOf = (html: string, whole: boolean): Token[] => {
  const tokens: Token[] = [];
  const add = (kind: Token['kind'], start: number, end: number, name = ''): number => {
    tokens.push({ kind, start, end, name });
    return end;
  };
  let at = 0;
  while (at < html.length) {
    if (html.startsWith('<!--', at)) {
      const close = html.indexOf('-->', at + 2);
      at = add('comment', at, close === -1 ? html.length : close + 3);
    } else if (/^<[a-zA-Z/!]/.test(html.slice(at, at + 2))) {
      const end = tagEnd(html, at);
      const name = /^<\/?([^\s/>]*)/.exec(html.slice(at, end))![1]!.toLowerCase();
      if (html[at + 1] === '/') at = add('close', at, end, name);
      else if (VOID.test(name) || html[at + 1] === '!' || html[end - 2] === '/') at = add('alone', at, end, name);
      else if (RAW.test(name) || (whole && name === 'pre')) at = add('alone', at, elementEnd(html, end, name), name);
      else at = add('open', at, end, name);
    } else if (html.startsWith('${', at) && !isEscaped(html, at)) {
      const end = templateExpressionEnd(html, at);
      const stop = end === -1 ? html.length : end;
      at = add(DIRECTIVE.test(html.slice(at, stop)) ? 'block' : 'value', at, stop);
    } else {
      const text = at++;
      while (at < html.length && html[at] !== '<' && (html[at] !== '$' || html[at + 1] !== '{' || isEscaped(html, at)))
        at++;
      const last = tokens[tokens.length - 1];
      // A `<` that opens no tag is text, and so is what follows it
      if (last?.kind === 'text') last.end = at;
      else add('text', text, at);
    }
  }
  return tokens;
};

/** Where the element `name`, whose start tag ends at `from`, ends: a `<pre>` with those inside it counted */
const elementEnd = (html: string, from: number, name: string): number => {
  const tag = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*>`, 'gi');
  tag.lastIndex = from;
  let open = 1;
  for (let found = tag.exec(html); found; found = tag.exec(html)) {
    if (found[1]) open--;
    else if (!RAW.test(name)) open++;
    if (open === 0) return found.index + found[0].length;
  }
  return html.length;
};

/**
 * The edits that leave a template's whitespace as the page shows it. `edges` is what goes at its start and its end:
 * all of it (`trim`), or what holds a line break (`layout`), for a branch, whose text stands in a line of the
 * template around it.
 */
export const whitespaceEdits = (html: string, edges: 'trim' | 'layout'): WhitespaceEdit[] => {
  const edits: WhitespaceEdit[] = [];
  const tokens = tokensOf(html, true);
  const isHole = (token?: Token): boolean => token?.kind === 'value' || token?.kind === 'block';
  tokens.forEach((token, index) => {
    if (token.kind !== 'text') return;
    const before = tokens[index - 1];
    const after = tokens[index + 1];
    const text = html.slice(token.start, token.end);
    const write = (start: number, end: number, replacement: string): void => {
      if (text.slice(start, end) !== replacement)
        edits.push({ start: token.start + start, end: token.start + end, replacement });
    };
    /** Whitespace at the start or the end of the template */
    const atEdge = (run: string): string => (edges === 'trim' || LINE_BREAK.test(run) ? '' : ' ');

    if (ALL_SPACE.test(text)) {
      if (!before || !after) return write(0, text.length, before || after ? atEdge(text) : '');
      // `<td> ${name} </td>`: the element holds the `${…}` alone
      const closes = (at: number): boolean => {
        const next = tokens[at];
        return next?.kind === 'close' || (next?.kind === 'text' && tokens[at + 1]?.kind === 'close' && blank(next));
      };
      const opens = (at: number): boolean => {
        const last = tokens[at];
        return last?.kind === 'open' || (last?.kind === 'text' && tokens[at - 1]?.kind === 'open' && blank(last));
      };
      const blank = (other: Token): boolean => ALL_SPACE.test(html.slice(other.start, other.end));
      const alone =
        (before.kind === 'open' && isHole(after) && closes(index + 2)) ||
        (after.kind === 'close' && isHole(before) && opens(index - 2));
      const inLine =
        !LINE_BREAK.test(text) ||
        (before.kind === 'value' && after.kind !== 'close') ||
        (after.kind === 'value' && before.kind !== 'open');
      return write(0, text.length, inLine && !alone ? ' ' : '');
    }
    for (const { 0: run, index: at } of text.matchAll(SPACES)) {
      const first = at === 0;
      const last = at + run.length === text.length;
      const inElement =
        LINE_BREAK.test(run) && ((first && before?.kind === 'open') || (last && after?.kind === 'close'));
      write(at, at + run.length, (first && !before) || (last && !after) ? atEdge(run) : inElement ? '' : ' ');
    }
  });
  return edits;
};

/** Attributes whose value is a list of parts, which any whitespace separates */
const LISTED = /^(?:class|d)$/;

/** An attribute of a tag, as it is written out: its value with the quotes around it, or '' */
interface TagAttribute {
  name: string;
  value: string;
}

/** The text of an attribute's value without its `${…}`s */
const valueText = (value: string): string => {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const end = value.startsWith('${', i) && !isEscaped(value, i) ? templateExpressionEnd(value, i) : -1;
    if (end === -1) out += value[i];
    else i = end - 1;
  }
  return out;
};

/** The attributes of a start tag, from after its name to its `>`: a `${…}` that stands alone in it is left out */
const attributesOf = (tag: string, from: number, to: number): TagAttribute[] => {
  const attributes: TagAttribute[] = [];
  let i = from;
  const space = (): void => {
    while (i < to && SPACE.test(tag[i]!)) i++;
  };
  for (space(); i < to; space()) {
    if (tag.startsWith('${', i)) {
      const end = templateExpressionEnd(tag, i);
      i = end === -1 ? to : end;
      continue;
    }
    const start = i++;
    while (i < to && !/[\s=]/.test(tag[i]!)) i++;
    const name = tag.slice(start, i);
    space();
    if (tag[i] !== '=') {
      attributes.push({ name, value: '' });
      continue;
    }
    i++;
    space();
    const quote = tag[i] === '"' || tag[i] === "'" ? tag[i]! : '';
    const open = quote ? ++i : i;
    while (i < to && (quote ? tag[i] !== quote : !SPACE.test(tag[i]!))) {
      const end = tag.startsWith('${', i) && !isEscaped(tag, i) ? templateExpressionEnd(tag, i) : -1;
      i = end === -1 ? i + 1 : end;
    }
    const value = valueText(tag.slice(open, i));
    if (quote) i++;
    // A value that a `${…}` alone gave is empty: without quotes the browser would read the next attribute as it
    const written = LISTED.test(name) ? value.replace(SPACES, ' ').trim() : value;
    attributes.push({ name, value: quote ? quote + written + quote : written || '""' });
  }
  return attributes;
};

/**
 * Markup without its `${…}`s, each tag as short as it can be written. `leftOut` names the attributes of an element
 * that a binding writes as a property, by the attributes it has: an attribute left in the template would mean
 * "present" for a true-or-false one, or be a stale default for `value`.
 */
export const staticMarkup = (
  html: string,
  leftOut?: (attributes: ReadonlyMap<string, string>) => ReadonlySet<string> | undefined,
): string => {
  let out = '';
  for (const { kind, start, end, name } of tokensOf(html, false)) {
    const text = html.slice(start, end);
    if (kind === 'value' || kind === 'block') continue;
    if ((kind !== 'open' && kind !== 'alone') || text[1] === '!') {
      out += kind === 'close' ? `</${text.slice(2, 2 + name.length)}>` : text;
      continue;
    }
    const close = tagEnd(text, 0);
    const selfClosing = text[close - 2] === '/' && !/=[^\s"']*\/>$/.test(text.slice(0, close));
    const attributes = attributesOf(text, 1 + name.length, close - (selfClosing ? 2 : 1));
    const drop = leftOut?.(new Map(attributes.map((attribute) => [attribute.name, attribute.value])));
    out += text.slice(0, 1 + name.length);
    let last = '';
    for (const attribute of attributes) {
      if (drop?.has(attribute.name)) continue;
      last = attribute.value;
      out += ` ${attribute.name}${last && `=${last}`}`;
    }
    // An element of HTML without an end tag needs no `/`; after an unquoted value one would be a part of it
    if (selfClosing && !VOID.test(name)) out += last && !/["']$/.test(last) ? ' /' : '/';
    out += '>' + text.slice(close);
  }
  return out;
};
