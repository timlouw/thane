/**
 * What compiled bindings call: the branches of a `when()`, and the writes that take more than one statement.
 */

import { __T } from './component.js';
import { __endAll, type Cleanups } from './signal.js';
import type { Signal } from './types.js';

/** The content of each branch that has shown, by its markup: parsed once, and copied for every row that shows it */
const contents = new Map<string, HTMLTemplateElement>();

/**
 * @internal — One branch of a `when()`: its content is in the page, between two comments, while `shown()` is true.
 * That is asked again when one of `signals` changes. What is between the comments at the start is the content that the
 * markup came with. `bind` binds the content, from its first node on, and adds what ends with it to `cleanups`.
 */
export const __bindIf = (
  start: Node,
  end: Node,
  signals: Signal<any>[],
  shown: () => unknown,
  markup: string,
  bind: (first: Node, cleanups: Cleanups) => void,
): (() => void) => {
  const cleanups: Cleanups = [];
  let showing = start.nextSibling !== end;
  if (showing) bind(start.nextSibling!, cleanups);

  const update = (): void => {
    if (!shown() === !showing) return;
    showing = !showing;
    if (showing) {
      let template = contents.get(markup);
      if (!template) contents.set(markup, (template = __T(markup)));
      end.parentNode!.insertBefore(template.content.cloneNode(true), end);
      bind(start.nextSibling!, cleanups);
    } else {
      // Everything between the two goes: the content, and rows, branches and hosts that ended up at its top level
      while (start.nextSibling !== end) (start.nextSibling as ChildNode).remove();
      __endAll(cleanups);
    }
  };
  const stops = signals.map((signal) => signal.subscribe(update, true));
  update();

  return () => {
    __endAll(stops);
    __endAll(cleanups);
  };
};

/**
 * @internal — Writes the attribute a binding gives. `null` and `undefined` leave it out, so
 * `aria-current=${selected() ? 'page' : undefined}` has the attribute or has not; anything else is written as text,
 * `true` and `false` as those words (what `aria-pressed` and `draggable` take).
 */
export const __at = (el: Element, name: string, value: unknown): void =>
  value == null ? el.removeAttribute(name) : el.setAttribute(name, value as string);

/**
 * @internal — Writes the value of a `<select>` whose options come from a binding. A select can only show an option
 * it has, and takes its first one when the chosen one is not there or goes: so the value is written again when
 * the options have changed, before the page is painted.
 */
export const __sv = (select: HTMLSelectElement & { __v?: string }, value: unknown): void => {
  if (select.__v === undefined) {
    new MutationObserver(() => (select.value = select.__v!)).observe(select, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: ['value'],
    });
  }
  select.value = select.__v = `${value ?? ''}`;
};
