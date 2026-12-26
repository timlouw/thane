export const PUBLIC_RUNTIME_SPECIFIER = 'thane';
export const INTERNAL_RUNTIME_SPECIFIER = 'thane/runtime';
/** Where a `thane dev` build's compiled code imports the helpers of HOT_RUNTIME_HELPER from: no built app imports it */
export const HOT_RUNTIME_SPECIFIER = 'thane/runtime/hot';

export const RUNTIME_HELPER = {
  /** A branch of a `when()` (runtime/dom-binding.ts) */
  IF: '__bindIf',
  /** The rows of a `repeat()`: gives the function that shows items as them (runtime/list.ts, as all up to SELECT) */
  LIST: '__list',
  /** Makes the rows of a list whose rows have nothing to clean up, several at a time */
  BATCH_ROWS: '__batchRows',
  /** Makes the rows of any other list one by one */
  EACH_ROW: '__eachRow',
  /** Ends what a list's rows own */
  END_ROWS: '__endRows',
  /** Shows a list's `empty` while it has no item */
  EMPTY: '__empty',
  /** The row an event happened in */
  ROW_OF: '__rowOf',
  /** A binding that compares a signal with the row's key: one subscription for the list */
  SELECT: '__select',
  TEMPLATE: '__T',
  /** `__T` for the markup of a row, a fragment or an empty list that stands in an `<svg>` or a `<math>` (runtime/foreign.ts) */
  FOREIGN_TEMPLATE: '__tf',
  /** The initializer of a `when()` branch that stands in one (runtime/foreign.ts) */
  FOREIGN_BRANCH: '__bf',
  /** Adds a component's stylesheet to the page, once: takes the selector, the text and, for a text the build does not know whole, `__scopeStyles` */
  STYLES: '__styles',
  /** Scopes a stylesheet to a component as the app runs (runtime/css-scope.ts) */
  SCOPE_STYLES: '__scopeStyles',
  REGISTER_COMPONENT: '__registerComponent',
  REGISTER_COMPONENT_LEAN: '__registerComponentLean',
  REGISTER_PAGE: '__registerPage',
  ROW_CHILD: '__rc',
  MOUNT_FRAGMENT: '__mf',
  SIGNAL: '__sig',
  MOUNT_COMPONENT: 'mountComponent',
  /** A binding followed by what it reads as it runs: takes its update function (runtime/signal.ts) */
  TRACK: '__track',
  /** The key of a child's props under which its parent hands it what the props follow (runtime/component.ts) */
  PROPS_KEY: '__pk',
  /** What the bindings of a component that read its props subscribe to: takes the props */
  PROPS_FOLLOWED: '__pf',
  /** Several signals as one thing to subscribe to */
  ANY: '__any',
  /** Writes an attribute a binding gives, and leaves it out for `null` and `undefined`: takes the element, the name and the value (runtime/dom-binding.ts) */
  ATTRIBUTE: '__at',
  /** Writes the value of a `<select>` whose options a binding makes, and again as they change: takes the element and the value (runtime/dom-binding.ts) */
  SELECT_VALUE: '__sv',
  /** An async computed, `computed(async …)`: takes a function of the run that returns the app's function (runtime/async-computed.ts) */
  ASYNC_COMPUTED: '__ac',
  /** The optimistic values of the action call that is starting: its function takes them where it starts (runtime/action.ts) */
  OPTIMISTIC: '__opt',
} as const;

export type RuntimeHelperName = (typeof RUNTIME_HELPER)[keyof typeof RUNTIME_HELPER];

/** The helpers that only a `thane dev` build's compiled code calls, imported from HOT_RUNTIME_SPECIFIER */
export const HOT_RUNTIME_HELPER = {
  /** `registerGlobalStyles` for a module: takes the module's key, `registerGlobalStyles` and the styles (runtime/hot.ts) */
  GLOBAL_STYLES: '__hotGlobalStyles',
  /** A signal of a setup, or of a module's top level, kept through a hot update (runtime/hot.ts) */
  SIGNAL: '__hotSignal',
} as const;

/**
 * The property of an async computed that its runtime sets once a run has given a value (runtime/async-computed.ts):
 * 2 while that value answers what the computed asks, 1 once a signal it read has changed. The compiled
 * `when(user, ready, { loading, failed })` reads it: `ready` shows for a value that has loaded, whatever the value
 * is, and stays when reading the same thing again fails (ASYNC_KEPT)
 */
export const ASYNC_LOADED = '_l';

/** What ASYNC_LOADED is above while the value that loaded still answers what the computed asks */
export const ASYNC_KEPT = 1;
