/** The marks a template carries while it is compiled, and the edits that write them. */

import {
  type HtmlElement,
  type BindingInfo as ParsedBindingInfo,
  type ParsedTemplate,
} from '../../utils/html-parser/index.js';
import { logger, PLUGIN_NAME, type SourceEdit } from '../../utils/index.js';

/** Where the ids of a file's bound places come from, one count for all its templates */
export interface Ids {
  next: number;
}

/** The next id: `b…`, or `i…` for a place that a row writes from its item */
export const nextId = (ids: Ids, prefix: 'b' | 'i' = 'b'): string => `${prefix}${ids.next++}`;

/**
 * The attribute that marks a bound element while its template is compiled: the element's
 * position in the emitted template is computed from it, and the emitted HTML carries none. It is
 * never the developer's `id`, which stays on its element and is not used to find it.
 */
export const BOUND_MARK = 'data-thane-ref';

/**
 * The comment that marks an anchor while its template is compiled: a `when()` without an else-branch sits
 * between `(` and `)`, one with both has `(` then-branch `|` else-branch `)`, and `.` is a single anchor, the
 * end of a list or the place of a child component, each with the directive's id. A text
 * binding's marker is the id alone (`<!--b3-->`, the text node after it is the binding's). The
 * emitted HTML carries the same comments without data (`<!---->`).
 */
export const anchorMark = (id: string, kind: '(' | '|' | ')' | '.'): string => `<!--${id}${kind}-->`;

/** A template without its bound-element marks. */
export const stripBoundMarks = (html: string): string => html.replace(/ data-thane-ref="[^"]*"/g, '');

/** A template without its compile-time marks: the HTML that is emitted, which holds no id. */
export const stripMarks = (html: string): string => stripBoundMarks(html).replace(/<!--[ib]\d+[(|).]?-->/g, '<!---->');

/** The elements of a template that are bound, each with one id for all that is bound on it */
export const createBoundElements = () => {
  const ids = new Map<HtmlElement, string>();
  return {
    /** The element's id: `fresh` gives it one when it has none yet */
    idOf: (element: HtmlElement, fresh: () => string): string => {
      const id = ids.get(element) ?? fresh();
      ids.set(element, id);
      return id;
    },
    /** The edits that mark each element with its id (BOUND_MARK) */
    marks: (): SourceEdit[] =>
      [...ids].map(([{ tagNameEnd }, id]) => ({
        start: tagNameEnd,
        end: tagNameEnd,
        replacement: ` ${BOUND_MARK}="${id}"`,
      })),
  };
};

/** The edit that writes `replacement` in the place of what a binding was parsed from */
export const replaceBinding = (binding: ParsedBindingInfo, replacement: string): SourceEdit => ({
  start: binding.expressionStart,
  end: binding.expressionEnd,
  replacement,
});

/** Whether an element's text is shown as it is laid out in the file: it is a `<pre>`, or in one */
export const isPreformatted = (element: HtmlElement | null | undefined): boolean => {
  for (let at = element; at; at = at.parent) if (at.tagName.toLowerCase() === 'pre') return true;
  return false;
};

/**
 * The attributes of each element that its bindings write as a DOM property (checked, disabled, value, …), for
 * `staticMarkup` to leave out: the property is set when the element is bound. `class` stays: an empty class
 * attribute is harmless and lets the first write be skipped when the value is empty. A `class:name` toggle is not
 * an attribute at all, and goes too.
 */
export const writtenAsProperties = (
  bindings: readonly {
    id?: string;
    elementId?: string;
    property?: string | undefined;
    domProperty?: string | undefined;
  }[],
): ((attributes: ReadonlyMap<string, string>) => ReadonlySet<string> | undefined) => {
  const byMark = new Map<string, Set<string>>();
  for (const { id, elementId, property, domProperty } of bindings) {
    const toggle = !!property?.startsWith('class:');
    if (!property || (!toggle && (!domProperty || domProperty === 'className'))) continue;
    const mark = `"${id ?? elementId}"`;
    byMark.set(mark, (byMark.get(mark) ?? new Set()).add(property));
  }
  return (attributes) => byMark.get(attributes.get(BOUND_MARK) ?? '');
};

/**
 * Show a template's parse diagnostics to the developer: an error as a warning, a warning as info.
 * Every template string is reported where it is parsed first: the component template, a when()
 * branch and a row template.
 */
export const reportParseDiagnostics = (parsed: ParsedTemplate): void => {
  for (const diag of parsed.diagnostics) {
    const message = `Template parse ${diag.severity}: ${diag.message} (at position ${diag.position})`;
    if (diag.severity === 'error') logger.warn(PLUGIN_NAME.REACTIVE, message);
    else logger.info(PLUGIN_NAME.REACTIVE, message);
  }
};
