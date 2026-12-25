/**
 * HTML Parser — Utility functions for working with parsed HTML
 */

import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { VOID_ELEMENTS, type HtmlElement } from './types.js';

/** An element with nothing read of it yet but its name */
export const createEmptyElement = (tagName: string, tagStart = 0, tagNameEnd = 0): HtmlElement => ({
  tagName,
  tagStart,
  tagNameEnd,
  openTagEnd: 0,
  closeTagStart: 0,
  closeTagEnd: 0,
  attributes: new Map(),
  children: [],
  parent: null,
  isSelfClosing: false,
  isVoid: VOID_ELEMENTS.has(tagName.toLowerCase()),
  textContent: [],
});

export function walkElements(elements: HtmlElement[], callback: (element: HtmlElement) => void): void {
  for (const element of elements) {
    callback(element);
    walkElements(element.children, callback);
  }
}

/** The two languages a browser reads inside HTML, by the element that opens each */
export type ForeignRoot = 'svg' | 'math';

/** The elements of SVG and MathML that hold HTML, by their lower-case names */
const HOLDS_HTML = new Set(['foreignobject', 'desc', 'title', 'mi', 'mo', 'mn', 'ms', 'mtext']);

/** Whether an element inside an `<svg>` or a `<math>` holds HTML: a `<foreignObject>` does, and MathML's text does */
export const holdsHtml = (tag: string): boolean => HOLDS_HTML.has(tag.toLowerCase());

/** The language of what `element` holds: SVG or MathML in one of their elements, and HTML (undefined) elsewhere */
export function foreignContent(element: HtmlElement | null | undefined): ForeignRoot | undefined {
  for (let el = element; el; el = el.parent) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'svg' || tag === 'math') return tag;
    if (holdsHtml(tag)) return undefined;
  }
  return undefined;
}

/** Whether the element is one of SVG's: an `<svg>`, or in one and not in the HTML of a `<foreignObject>`. */
export function isInsideSvg(element: HtmlElement | null): boolean {
  return element?.tagName.toLowerCase() === 'svg' || foreignContent(element?.parent) === 'svg';
}

const SVG_ELEMENT =
  /^(?:animate(?:Motion|Transform)?|circle|clipPath|defs|desc|ellipse|fe[A-Z]\w+|filter|foreignObject|g|image|line|linearGradient|marker|mask|metadata|mpath|path|pattern|poly(?:gon|line)|radialGradient|rect|set|stop|switch|symbol|text|textPath|tspan|use|view)$/i;
const MATH_ELEMENT =
  /^(?:annotation|m(?:error|frac|i|multiscripts|n|o|over|padded|phantom|root|row|s|space|sqrt|style|sub|subsup|sup|table|td|text|tr|under|underover)|semantics)$/;

/** The language of a fragment by its first element, for one that stands in no template: `<path …>` is SVG's */
export const foreignByName = (markup: string): ForeignRoot | undefined => {
  const name = /<([A-Za-z][\w-]*)/.exec(markup)?.[1];
  return !name ? undefined : SVG_ELEMENT.test(name) ? 'svg' : MATH_ELEMENT.test(name) ? 'math' : undefined;
};

/** An element that stands for the `<svg>` or the `<math>` around a template: what its roots are inside */
export const foreignElement = (root: ForeignRoot): HtmlElement => createEmptyElement(root);

/**
 * Attributes that a dynamic binding writes as a DOM property on HTML elements. For the boolean
 * ones (`checked`, `disabled`, …) an attribute write would mean "present" whatever the value;
 * for `value` the attribute is only the default, not what the field shows. The static
 * template ships none of these attributes for a bound element (see stripPropertyBoundAttributes).
 * `class` goes through `className` because it is the cheaper write.
 */
const HTML_ATTRIBUTE_PROPERTIES: Record<string, string> = {
  class: 'className',
  style: 'style.cssText',
  value: 'value',
  checked: 'checked',
  selected: 'selected',
  disabled: 'disabled',
  open: 'open',
  hidden: 'hidden',
  readonly: 'readOnly',
  required: 'required',
  multiple: 'multiple',
  indeterminate: 'indeterminate',
  muted: 'muted',
};

/** What attributeDomProperty gives for the value of a `<select>` whose options come from a `${…}` (the runtime's `__sv`) */
export const SELECT_VALUE = 'select.value';

/** Whether an element's content is not all there in its template: a `${…}` in it, or in an attribute inside it */
const hasDynamicContent = (element: HtmlElement): boolean =>
  element.textContent.some((text) => text.content.includes('${')) ||
  element.children.some(
    (child) => [...child.attributes.values()].some((attr) => attr.value.includes('${')) || hasDynamicContent(child),
  );

/**
 * The DOM property a dynamic attribute is written through instead of `setAttribute`, or
 * undefined for a plain attribute. SVG elements keep `setAttribute` for everything (their
 * `className` is a read-only SVGAnimatedString, and the table is about HTML form semantics).
 */
export function attributeDomProperty(attrName: string, element: HtmlElement | null): string | undefined {
  if (isInsideSvg(element)) return undefined;
  const property = HTML_ATTRIBUTE_PROPERTIES[attrName.toLowerCase()];
  return property === 'value' && element?.tagName.toLowerCase() === 'select' && hasDynamicContent(element)
    ? SELECT_VALUE
    : property;
}

/** The character references people write by name; any other has its character to write, or its number */
// prettier-ignore
const CHARACTERS: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', shy: '\u00ad', copy: '©', reg: '®', trade: '™',
  hellip: '…', middot: '·', bull: '•', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  laquo: '«', raquo: '»', times: '×', deg: '°', euro: '€', pound: '£', larr: '←', rarr: '→', uarr: '↑', darr: '↓',
};

/**
 * The text a browser reads in the static part of an attribute, for a value that script writes: `&amp;` is the
 * character `&`, by its name or its number, escaped for the template literal it goes into.
 */
export const readCharacterReferences = (text: string): string =>
  text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g, (written, decimal, hex, name) => {
    const code = decimal ? Number(decimal) : hex ? parseInt(hex, 16) : undefined;
    const character =
      code === undefined
        ? CHARACTERS[name as string]
        : code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : undefined;
    if (character === undefined)
      throw new TemplateError(
        ErrorCode.TEMPLATE_STRUCTURE,
        `\`${snippet(written)}\` stands beside a \`\${…}\` in an attribute, where the compiler does not know this name.`,
        'Write the character itself, or its number: `&#8364;`.',
        written,
      );
    return character === '\r' ? '\\r' : /[\\`$]/.test(character) ? `\\${character}` : character;
  });

/**
 * An escape sequence that is valid in an untagged template literal, or a lone backslash: a tagged
 * template may also hold invalid ones (`\u` without hex digits, `\x1`, `\08`, `\9`).
 */
const _templateEscapeRe = /\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|u\{[0-9a-fA-F]+\}|0(?![0-9])|[^xu0-9])|\\|`|\$\{/g;

/**
 * The one escaper for every template the compiler emits into a JS template literal.
 * Templates are carried as written in the source (raw), so the escape sequences the developer
 * wrote (`\\`, `` \` ``, `\${`, `\n`, …) are kept as they are; a backtick or `${` that is not
 * escaped (text the compiler put there) is escaped, so the literal can neither end early nor
 * interpolate. An escape that only a tagged template allows (`` html`C:\users` ``) gets its
 * backslash doubled, so it is shown as written instead of failing the build.
 */
export function escapeTemplateLiteral(s: string): string {
  return s.replace(_templateEscapeRe, (m) => (m === '\\' ? '\\\\' : m[0] === '\\' ? m : '\\' + m));
}

/** A plain string as raw template text: backslashes, backticks and `${` escaped, so that it reads back as itself */
const escapeRawTemplateLiteral = (s: string): string =>
  s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');

// What HTML cannot carry as it is: a control character that is not whitespace, and half of a surrogate pair
const _notMarkupRe = /[\0-\x08\x0e-\x1f\x7f-\x9f]|\p{Cs}/u;
// What markup would read as something else: the characters of tags and references (and of quotes, in an
// attribute's value), and the whitespace a template's whitespace step changes (at either end, before more
// whitespace, or anything but a space)
const _textMarkupRe = /[&<>]|^\s|\s$|\s(?=\s)|[^\S ]/g;
const _attributeMarkupRe = /[&<>"']|^\s|\s$|\s(?=\s)|[^\S ]/g;
const _markupNames: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/**
 * A signal's literal initial value as the markup a template holds for it, as text or, for `attribute`, in a
 * quoted attribute value: the browser reads it back as exactly that value, and so does the JS template
 * literal the template is emitted into. Undefined for a value markup cannot carry, which is then not in the
 * template.
 */
export function initialValueMarkup(value: string | number | boolean, attribute = false): string | undefined {
  const text = String(value);
  if (_notMarkupRe.test(text)) return undefined;
  return escapeRawTemplateLiteral(
    text.replace(attribute ? _attributeMarkupRe : _textMarkupRe, (c) => _markupNames[c] ?? `&#${c.charCodeAt(0)};`),
  );
}
