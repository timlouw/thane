export type ReadonlySignal<T> = {
  (): T;
  subscribe: (callback: (value: T) => void, skipInitial?: boolean) => () => void;
};

declare const writable: unique symbol;

/**
 * A signal: read it with `signal()`, set it with `signal(value)`. A ReadonlySignal (a computed) is not one: the brand,
 * which exists only in the types, keeps one from being passed where a signal is written (`bind:value`, a
 * `Signal<T>` prop).
 */
export type Signal<T> = ReadonlySignal<T> & {
  (newValue: T): T;
  readonly [writable]: true;
};

/**
 * What `computed(async (signal) => …)` returns: a value that is loaded. Read it with `user()`, which is the last
 * value it loaded, and `undefined` until the first one is in. It starts when it is first read, and runs again when
 * a signal its function read has changed, before or after any `await`; of two runs the newest wins.
 */
export type AsyncComputed<T> = ReadonlySignal<T | undefined> & {
  /** Whether a run is in flight: the first load, or a reload */
  loading: ReadonlySignal<boolean>;
  /** What the latest run threw, and `undefined` when it did not: a new run clears it */
  error: ReadonlySignal<unknown>;
  /** Runs it again now */
  reload: () => void;
  /** The value, once the run in flight has ended; rejects with what that run threw. `await user.load()` is how other async code reads it */
  load: () => Promise<T>;
  /** Stops it: the run in flight is aborted, and nothing starts another */
  dispose: () => void;
};
export type ComponentRoot = HTMLElement;
