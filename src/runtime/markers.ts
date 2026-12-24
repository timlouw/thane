/**
 * The template markers: the `html` and `css` template tags and the `when()` and `repeat()` directives. The
 * compiler turns each of them into DOM code, so none of them runs in a built app; they are imported so that
 * editors, tests and the type checker know them as real symbols. Nothing is bundled for them: a component's
 * use of them is compiled away, and the import then goes unused.
 *
 * Called at run time, which only happens outside a compiled component template (in a file the
 * compiler does not compile, or under another name than the marker's own), they throw.
 */

const compiledAway = (marker: string): never => {
  throw new Error(
    `[thane] ${marker} runs only inside a component's template, which the compiler turns into DOM code. ` +
      'Use it in the template a defineComponent() or definePage() setup returns, under its own name.',
  );
};

import type { AsyncComputed } from './types.js';

declare const fragmentBrand: unique symbol;

/**
 * An html template as a value: a component's template, a fragment of one, a row's or a branch's, a child
 * component call, a directive in a template. The compiler turns each into DOM code where it is used, so a
 * fragment has nothing to read or call; it goes where a template goes.
 */
export interface Fragment {
  readonly [fragmentBrand]: true;
}

/** What a directive takes as a template: an html template, or a plain template literal of markup */
type DirectiveTemplate = Fragment | string;

/**
 * What `when()` is given first. A condition is any value, read for its truthiness, but not one that is always a
 * function: a signal is a function, and one passed without its call would always be truthy and never update,
 * `when(open())`, not `when(open)`. A value that may be missing is a condition, a signal among them:
 * `when(found, (s) => …)`, where `found` is a `Signal<Item> | undefined`, shows the branch while there is one. An
 * async computed is given itself, `when(user, …)`: what shows is its state, not its truthiness.
 */
type Condition<T> = [T] extends [AsyncComputed<unknown>] ? T : [T] extends [(...args: never[]) => unknown] ? never : T;

/** A value that passed a truthiness check: without `null`, `undefined`, `false`, `0` and `''` */
export type Truthy<T> = Exclude<T, null | undefined | false | 0 | 0n | ''>;

/** What `when()` shows for an async computed while it has no value to show; one left out shows nothing */
interface AsyncStates {
  /** Shown until the first value is in */
  loading?: DirectiveTemplate;
  /**
   * Shown while the latest run has failed and nothing that loaded answers what it asked: a first load, or one a
   * changed signal asked for. Its `error()` is what the run threw, and `reload()` runs it again
   */
  failed?: DirectiveTemplate;
}

/**
 * What a function as `when()`'s second argument receives, which is the value in both forms: a truthy condition's
 * value, or what an async computed has loaded, without the `undefined` of the first load
 */
type Shown<T> = [T] extends [AsyncComputed<infer V>] ? V : Truthy<T>;

/** `when()`'s third argument: the else-branch of a condition, or an async computed's other states */
type Otherwise<T> = [T] extends [AsyncComputed<unknown>] ? AsyncStates : DirectiveTemplate;

/**
 * What a template's `${…}` takes, as an editor and `tsc` read it: anything. A handler among them, `(e) => …`, takes
 * an event of any type; the build's type check gives each one the type of its own event.
 */
type TemplateValue = ((event: any) => unknown) | {} | null | undefined | void;

/** An HTML template: a component's markup, or a row's or a branch's. */
export function html(_strings: TemplateStringsArray, ..._values: TemplateValue[]): Fragment {
  return compiledAway('html``');
}

/** A CSS template: a component's scoped styles, or a stylesheet for `registerGlobalStyles()`. */
export function css(_strings: TemplateStringsArray, ..._values: any[]): string {
  return compiledAway('css``');
}

/**
 * A conditional: shows `then` while `value` is truthy and `otherwise` (nothing when left out) while it is not,
 * `${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}`. A function as `then` receives the value, without
 * the falsy values (`null`, `undefined`, `false`, `0`, `''`): `${when(user(), (u) => html`<p>${u.name}</p>`)}`.
 *
 * Given an async computed itself, it shows what the computed has to show,
 * `${when(user, (u) => html`<p>${u.name}</p>`, { loading: html`<p>Loading…</p>`, failed: html`<p>Failed</p>` })}`:
 * `then` once a value has loaded, whatever the value is, on through every reload, and through one that fails;
 * `loading` until then; `failed` while the latest run has failed with nothing loaded for what it asked. A function
 * as `then` receives what the computed has loaded.
 */
export function when<T>(
  _value: Condition<T>,
  _then: DirectiveTemplate | ((value: Shown<T>) => DirectiveTemplate),
  _otherwise?: Otherwise<T>,
): Fragment {
  return compiledAway('when()');
}

/**
 * The names of an item's properties that can key a row: the ones whose values are strings or numbers. An item
 * that is a string or a number has none (a mapped type over a primitive would give its methods' types).
 */
type KeyProperty<T> = T extends object
  ? { [K in keyof T]-?: T[K] extends string | number ? K : never }[keyof T]
  : never;

/** How `repeat()` keys its rows and what it shows while the list is empty */
export interface RepeatOptions<T> {
  /**
   * What identifies a row's item across updates: the name of one of its properties (`'id'`), or a function of
   * the item. Without a key, rows are matched by their index.
   */
  key?: KeyProperty<T> | ((item: T, index: number) => string | number);
  /** Shown while the list is empty: one element, `html\`<li>No items</li>\`` */
  empty?: DirectiveTemplate;
}

/**
 * A list: one row per item, `${repeat(items(), (item) => html`<li>${item.name}</li>`, { key: 'id' })}`. The row
 * is an arrow function written in the call, of the item and its index, that returns the row's template.
 */
export function repeat<T>(
  _items: readonly T[],
  _row: (item: T, index: number) => DirectiveTemplate,
  _options?: RepeatOptions<T>,
): Fragment {
  return compiledAway('repeat()');
}
