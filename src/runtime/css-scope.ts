/**
 * A component's stylesheet, made to apply to that component alone: each selector gets the component's class before
 * it, and its keyframes the component's name. A production build does this as it compiles (reactive-binding-compiler/
 * stylesheets.ts), and an app bundles none of it. What runs in the page is a development build, and a stylesheet the
 * build does not know whole: one with a `${…}`, or one another module or a function gives.
 */

const skipString = (s: string, i: number): number => {
  const q = s[i];
  // A backslash takes the character after it: `\"` is a quote of the string, and `\\` a backslash of it
  while (++i < s.length && s[i] !== q) if (s[i] === '\\') i++;
  return i;
};

function splitSelectorList(selectorList: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < selectorList.length; i++) {
    const ch = selectorList[i];

    if (ch === "'" || ch === '"') {
      i = skipString(selectorList, i);
      continue;
    }

    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;

    if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      parts.push(selectorList.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(selectorList.slice(start));
  return parts;
}

function scopeSingleSelector(selector: string, hostSelector: string): string {
  const trimmed = selector.trim();
  if (!trimmed) return trimmed;

  if (trimmed.includes('&')) {
    return trimmed.replace(/&/g, hostSelector);
  }

  if (trimmed.startsWith(':host(')) {
    const end = findMatchingBrace(trimmed, ':host'.length);
    if (end !== -1) {
      const hostSuffix = trimmed.slice(':host('.length, end).trim();
      const rest = trimmed.slice(end + 1);
      return `${hostSelector}${hostSuffix}${rest}`;
    }
  }

  if (trimmed === ':host') return hostSelector;
  if (trimmed.startsWith(':host')) return `${hostSelector}${trimmed.slice(':host'.length)}`;

  return `${hostSelector} ${trimmed}`;
}

// The `}` or `)` that closes the `{` or `(` at openIndex, outside strings; -1 if none
function findMatchingBrace(source: string, openIndex: number): number {
  const open = source[openIndex];
  const close = open === '(' ? ')' : '}';
  let depth = 0;

  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];

    if (ch === "'" || ch === '"') {
      i = skipString(source, i);
      continue;
    }

    if (ch === open) depth++;
    if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }

  return -1;
}

export function scopeCssRules(cssText: string, hostSelector: string): string {
  let out = '';
  let cursor = 0;

  while (cursor < cssText.length) {
    const open = cssText.indexOf('{', cursor);
    if (open === -1) {
      out += cssText.slice(cursor);
      break;
    }

    const prelude = cssText.slice(cursor, open);
    const close = findMatchingBrace(cssText, open);
    if (close === -1) {
      out += cssText.slice(cursor);
      break;
    }

    const body = cssText.slice(open + 1, close);
    const preludeTrimmed = prelude.trim();

    if (!preludeTrimmed) {
      out += `${prelude}{${body}}`;
      cursor = close + 1;
      continue;
    }

    if (preludeTrimmed.startsWith('@')) {
      if (/^@(media|supports|layer|container|document)/.test(preludeTrimmed)) {
        out += `${prelude}{${scopeCssRules(body, hostSelector)}}`;
      } else {
        out += `${prelude}{${body}}`;
      }
      cursor = close + 1;
      continue;
    }

    const scopedSelectors = splitSelectorList(prelude)
      .map((selector) => scopeSingleSelector(selector, hostSelector))
      .join(',');

    out += `${scopedSelectors}{${body}}`;
    cursor = close + 1;
  }

  return out;
}

/**
 * The keyframes a component's stylesheet defines are its own: `@keyframes spin` becomes
 * `@keyframes card-spin`, and so does every `animation` or `animation-name` in the stylesheet
 * that names it. A name the stylesheet does not define, such as a global animation, stays.
 */
export const scopeKeyframes = (cssText: string, scope: string): string => {
  const names = new Set(Array.from(cssText.matchAll(/keyframes\s+([\w-]+)/g), (match) => match[1]));
  // One pass renames the names after `keyframes` (a definition) and in an `animation` or `animation-name` value
  return names.size
    ? cssText.replace(
        /(keyframes\s+|animation(?:-name)?\s*:)([^;{}]*)/g,
        (_, head: string, rest: string) =>
          head + rest.replace(/[\w-]+/g, (name) => (names.has(name) ? scope + '-' + name : name)),
      )
    : cssText;
};

/** Turns a component's stylesheet into the text that applies to that component alone */
export type Scope = (cssText: string, selector: string) => string;

/** @internal */
export const __scopeStyles: Scope = (cssText, selector) =>
  scopeCssRules(scopeKeyframes(cssText, selector), `.${selector}`);
