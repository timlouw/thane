/**
 * Markup of SVG and MathML that a directive or a fragment places: a `<rect>` is one of SVG's only where the browser
 * reads it inside an `<svg>`, so the compiler writes such a template inside an element of its own, `<svg _>…</svg>`,
 * which is taken off here. Only an app with such a template carries this file.
 */

import { __T } from './component.js';
import type { Cleanups } from './signal.js';

/** Takes the outer element off, and gives its first node */
const unwrap = (outer: Element): Node | null => {
  const first = outer.firstChild;
  outer.replaceWith(...outer.childNodes);
  return first;
};

/** @internal — `__T` of markup written inside an `<svg>` or a `<math>` of the compiler's. */
export const __tf = (markup: string): HTMLTemplateElement => {
  const template = __T(markup);
  unwrap(template.content.firstElementChild!);
  return template;
};

/**
 * @internal — The initializer of a branch whose template is written inside an `<svg _>` or a `<math _>`. A branch that
 * shows from the start stands in the component's own template, as it is.
 */
export const __bf =
  (init: (first: Node, cleanups: Cleanups) => void) =>
  (first: Node, cleanups: Cleanups): void =>
    init((first as Element).hasAttribute?.('_') ? unwrap(first as Element)! : first, cleanups);
