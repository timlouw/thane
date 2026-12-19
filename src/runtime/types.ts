/** A signal that is only read, as a `computed()` is: call it for its value, and `subscribe()` to follow it. */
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
  /**
   * What the latest run threw, and `undefined` when it did not: a new run clears it. It is an `Error`, so
   * `user.error()?.message` is what to show; anything else that was thrown is the message of one, and its `cause`
   */
  error: ReadonlySignal<Error | undefined>;
  /** Runs it again now */
  reload: () => void;
  /** The value, once the run in flight has ended; rejects with what that run threw. `await user.load()` is how other async code reads it */
  load: () => Promise<T>;
  /** Stops it: the run in flight is aborted, and nothing starts another */
  dispose: () => void;
  /**
   * In the function of an `action()`: shows the value a save is expected to give, at once, over what has loaded.
   * `next` is that value, or a function of the current one: a value worked out from a read of this computed would
   * cover a newer one that loads meanwhile, and the build refuses it (THANE430). When the action throws it is
   * removed; when the action returns the computed reloads, and it is removed once the reloaded value is in. Given a
   * `key`, it takes the place of the value shown for that key: of two saves of one thing in flight, the later choice
   * shows
   */
  // Written as a method, which is what lets an `AsyncComputed<User>` be given where an `AsyncComputed<unknown>` is taken
  optimistic(next: T | ((current: T) => T), options?: { key: string | number }): void;
};

/**
 * What `action(async (…) => …)` returns: a function that runs the action. A call never rejects: its promise is
 * `true` when the action finished and `false` when it threw, and what it threw is `error()`.
 */
export type Action<A extends unknown[] = []> = {
  (...args: A): Promise<boolean>;
  /** Whether a call is in flight */
  pending: ReadonlySignal<boolean>;
  /**
   * What a call threw, until the next call starts: a new call clears it, and a call that ends well leaves what
   * another one threw. It is an `Error`; anything else that was thrown is the message of one, and its `cause`.
   * Something reads it (THANE421), unless the action catches its own failures: every `await` in a `try` whose
   * `catch` and `finally` throw nothing
   */
  error: ReadonlySignal<Error | undefined>;
};
export type ComponentRoot = HTMLElement;
