/**
 * HTML Parser — Utility functions for working with parsed HTML
 */

import type { HtmlElement } from './types.js';

export function walkElements(roots: HtmlElement[], callback: (element: HtmlElement, depth: number) => void): void {
  const walk = (elements: HtmlElement[], depth: number) => {
    for (const el of elements) {
      callback(el, depth);
      walk(el.children, depth + 1);
    }
  };
  walk(roots, 0);
}

/** Whether the element sits inside an `<svg>` subtree (including the `<svg>` element itself). */
export function isInsideSvg(element: HtmlElement | null): boolean {
  for (let el = element; el; el = el.parent) {
    if (el.tagName.toLowerCase() === 'svg') return true;
  }
  return false;
}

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
