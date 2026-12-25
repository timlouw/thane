/**
 * Signal — core reactive primitive.
 *
 * Memory model:
 *   - Shared subscribe function (one closure for all signals)
 *   - Per-signal state via properties on the function object (_v, _s, _nc)
 *
 * Notification model:
 *   - Depth counter (_nc) instead of array snapshot → zero-allocation hot path
 *   - Mid-notification unsubscribes null the slot; compaction after outermost notify
 *   - A write inside a subscriber (a cascade) is applied at once and notified after the current
 *     notification; each waiting signal then drains its own cascades before the next one
 *   - Cycle detection in development builds only: a cascade that never settles throws a clear
 *     error there; a production build has no check (it would cost every app bytes) and overflows
 *
 * Batching:
 *   - Writes apply immediately; notifications deferred until outermost batch ends
 *   - Each changed signal is notified once, with its final value (atomic multi-signal updates)
 *
 * Effect:
 *   - A dependency that notifies puts the effect in a queue, which is run when the outermost notification
 *     ends, after the computeds' own notifications: an effect runs after the subscribers of what it reads
 *   - A run asked for when no signal was written since the last one started is left out, so an effect runs
 *     once for a batch, or a cascade, that changes several of its dependencies
 *   - A batch's flush notifies its signals one outermost notification after the other, and nothing in one
 *     says that another follows: the effect runs after the first of its signals, with every value written.
 *     Running it after the last would take code in batch() or _flushPending(), which apps without an effect
 *     hold too
 *
 * Computed:
 *   - Dirty-marked when a dependency notifies; re-evaluated lazily, on the next read
 *   - A diamond notifies the join once, with the final value
 *   - Reads are fresh: read inside a notification pass or a batch() function, where a source may have
 *     changed without notifying yet, a computed computes again when any signal was written since
 */

import type { AsyncComputed, Signal, ReadonlySignal } from './types.js';

/**
 * False in a production build (`thane build --prod` defines it), which leaves the development checks
 * out. Undefined everywhere else, which keeps them.
 */
declare const __THANE_DEV__: boolean | undefined;

/**
 * Development builds: how deeply cascade drains are nested. Signals that keep setting each other nest
 * one drain inside the last until the stack overflows, after which writes can stop being notified; the
 * check stops them long before that. No real cascade is nested this deep.
 */
let _drainDepth = 0;
const MAX_DRAIN_DEPTH = 500;

/** Development builds: count one more nested drain, or stop a cycle with an error that says what it is */
function _enterDrain(): void {
  if (++_drainDepth > MAX_DRAIN_DEPTH) {
    // What is still queued would start the cycle again: dropped, so that later writes notify as usual
    _pendingSignals.clear();
    _computedPendingQueue.length = 0;
    _effectQueue.length = 0;
    throw new Error(
      "[thane] Signals keep setting each other: a subscriber's write triggers itself again, " +
        MAX_DRAIN_DEPTH +
        ' cascades deep. Look for two signals (or a computed and its source) whose subscribers set each other.',
    );
  }
}

/**
 * Development builds: the functions of the computeds that are working out their values now, the innermost
 * last, each with the selector of the component whose setup or `onMount` created the computed (none for a
 * store's). The function of a linked signal is here too, marked as one.
 */
const _deriving: [derivation: () => unknown, component: string | undefined, linked?: 1][] = [];

/**
 * Development builds: a signal is being written. While a computed works out its value that is an error, which
 * names the computed by its function and by its component: a write there happens whenever something reads the
 * computed, as often and in whatever order that is. The build reports the write it can see in the function and
 * in a function of its file that it calls (THANE418); this one is reached through a function the build did not
 * follow.
 */
function _refuseInComputed(): void {
  const deriving = _deriving[_deriving.length - 1];
  if (deriving) {
    throw new Error(
      '[thane] A signal is written while ' +
        _named(deriving) +
        ' works out its value. ' +
        (deriving[2] ? "A linked signal's function" : 'A computed') +
        ' only reads signals: make what is written a computed of its own, or write it in the handler or action that makes the change.',
    );
  }
}

/** Development builds: a computed or a linked signal as an error names it, by its function and by its component */
function _named(deriving: (typeof _deriving)[number]): string {
  const source = String(deriving[0]).replace(/\s+/g, ' ');
  return (
    (deriving[2] ? 'the linked signal' : 'the computed') +
    ' `' +
    (source.length > 80 ? source.slice(0, 79) + '…' : source) +
    '`' +
    (deriving[1] ? ' of the component `' + deriving[1] + '`' : '')
  );
}

/** @internal */
type SignalInternal<T> = Signal<T> & {
  _v: T; // current value
  _s: (((val: T) => void) | null)[]; // subscribers; null slots are unsubscribed entries awaiting compaction
  _nc: number; // notification depth counter (0 = idle)
  _nn: number; // number of null slots in _s
};

/** Subscriber slots, shared by signals and computeds. @internal */
export type Slots<T> = Pick<SignalInternal<T>, '_s' | '_nc' | '_nn'>;

/** Drop the null slots left by unsubscribes. Only called while the signal is not notifying. */
function _compact<T>(fn: Slots<T>): void {
  const subs = fn._s;
  const len = subs.length;
  let w = 0;
  for (let r = 0; r < len; r++) {
    const cb = subs[r];
    if (cb != null) subs[w++] = cb;
  }
  subs.length = w;
  fn._nn = 0;
}

/**
 * Shared subscribe — uses `this` to access the signal's _v, _s, _nc, _nn state.
 *
 * Unsubscribing nulls the entry's slot in place, which is constant time and keeps the
 * notification loop's indices valid, instead of splicing it out (which moved every later
 * entry and made tearing down N subscribers O(N²)). The closure remembers the slot it was
 * pushed into; it only scans when a compaction has moved the entry since.
 */
function sharedSubscribe<T>(this: SignalInternal<T>, callback: (val: T) => void, skipInitial?: boolean): () => void {
  const self = this;
  const subs = self._s;
  // An idle signal whose array is mostly dead slots (a list cleared and rebuilt with no
  // notification in between) is compacted before the new entry goes in, so the array
  // cannot grow without bound.
  if (self._nn > 0 && self._nc === 0 && self._nn > subs.length >> 1) _compact(self);
  const slot = subs.length;
  subs.push(callback);

  if (!skipInitial) {
    callback(self._v);
  }

  return () => {
    const s = self._s;
    const idx = s[slot] === callback ? slot : s.indexOf(callback);
    if (idx !== -1) {
      s[idx] = null;
      self._nn++;
    }
  };
}

/**
 * Create a reactive signal with an initial value. The value is read once: a signal made in a setup that starts
 * from another signal, `signal(form().email)`, is `linked(() => form().email)`, which follows it (THANE417).
 */
export const signal = <T>(initialValue: T): Signal<T> => {
  const fn = function reactiveFunction(newValue?: T): T {
    if (arguments.length === 0) {
      const tracker = _activeTracker;
      if (tracker !== null) tracker._track(fn as unknown as Signal<unknown>);
      return fn._v;
    }

    if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) _refuseInComputed();

    if (!Object.is(fn._v, newValue)) {
      fn._v = newValue!;
      _writes++;

      if (_notificationDepth) {
        _pendingSignals.add(fn as unknown as SignalInternal<unknown>);
        return fn._v;
      }

      _notifySubscribers(fn);
    }
    return fn._v;
  } as SignalInternal<T>;

  fn._v = initialValue;
  fn._s = [];
  fn._nc = 0;
  fn._nn = 0;

  fn.subscribe = sharedSubscribe;

  return fn as Signal<T>;
};

/** @internal — above 0 while subscribers or a batch() function run; a write then waits in _pendingSignals. */
let _notificationDepth = 0;

/** @internal — counts the writes that changed a value: a computed read in a notification pass compares it */
let _writes = 0;

/**
 * Hook for what waits until the outermost notification ends: the computeds' deferred notifications, and
 * the effects' runs once an effect exists (see _flushWaiting).
 * Stays null (tree-shaken) when neither `computed()` nor `effect()` is imported.
 * @internal
 */
let _computedFlushHook: (() => void) | null = null;

function _notifySubscribers<T>(fn: SignalInternal<T>): void {
  const subs = fn._s;
  const len = subs.length;
  if (len > 0) {
    _notificationDepth++;
    fn._nc++;
    for (let i = 0; i < len; i++) {
      const cb = subs[i];
      if (cb != null) {
        try {
          cb(fn._v);
        } catch (err) {
          // Re-throw asynchronously to avoid interrupting the notification loop
          queueMicrotask(() => {
            throw err;
          });
        }
      }
    }
    // Compact the slots nulled by unsubscribes once the outermost notification is done
    if (--fn._nc === 0 && fn._nn > 0) _compact(fn);
    if (--_notificationDepth === 0) {
      // Flush deferred cascade signals
      if (_pendingSignals.size > 0) _flushPending();
      // Flush deferred computed notifications
      if (_computedFlushHook) _computedFlushHook();
    }
  }
}

// ─────────────────────────────────────────────────────────────
//  Batching
// ─────────────────────────────────────────────────────────────

let _batchDepth = 0;

/**
 * Signals whose values changed during the current batch.
 * @internal
 */
const _pendingSignals = new Set<SignalInternal<unknown>>();

/** @internal — one pass: at depth 0 each pending signal drains its own cascades before the next. */
function _flushPending(): void {
  if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) {
    // The same drain, counted (development builds). A production build keeps only the loop below,
    // byte for byte as it was
    _enterDrain();
    try {
      const pending = Array.from(_pendingSignals);
      _pendingSignals.clear();
      for (let i = 0; i < pending.length; i++) _notifySubscribers(pending[i]!);
    } finally {
      _drainDepth--;
    }
    return;
  }
  const pending = Array.from(_pendingSignals);
  _pendingSignals.clear();
  for (let i = 0; i < pending.length; i++) {
    _notifySubscribers(pending[i]!);
  }
}

/**
 * @internal — a write whose subscribers are told now, in a notification pass too, where a write otherwise waits
 * for the pass to end. It is for state that the pass's own later subscribers read. Told at once, a `when()`
 * whose condition reads the state has taken its branch away before a binding of that branch runs; told at the
 * end of the pass, the binding ran first, on a condition that no longer held (async-computed.ts).
 */
export const __writeNow = <T>(target: Signal<T>, next: T): void => {
  const fn = target as unknown as SignalInternal<T>;
  if (!Object.is(fn._v, next)) {
    fn._v = next;
    _writes++;
    _pendingSignals.delete(fn as unknown as SignalInternal<unknown>);
    _notifySubscribers(fn);
  }
};

/**
 * Batch multiple signal updates — notifications fire once after the batch completes.
 * Batches nest; flush happens when the outermost batch ends.
 *
 * @example
 * batch(() => {
 *   firstName('Jane');
 *   lastName('Doe');
 * });
 * // Subscribers fire once with final values
 */
export function batch(fn: () => void): void {
  _batchDepth++;
  // fn()'s writes wait as a subscriber's do; the depth is back before the flush
  _notificationDepth++;
  try {
    fn();
  } finally {
    _notificationDepth--;
    if (!--_batchDepth) _flushPending();
  }
}

// ─────────────────────────────────────────────────────────────
//  Ownership
// ─────────────────────────────────────────────────────────────

/**
 * The cleanups of what is running now: a component's setup or `onMount`, or a run of an effect. A `computed()`
 * or an `effect()` created while it runs adds its dispose, and `onCleanup()` adds its function; the component
 * runs them when it is destroyed, the effect before its next run and when it is disposed. Null anywhere else
 * (an event handler, a store module), where what is created lives until it is disposed.
 */
let _owner: Owner | null = null;

/**
 * A list of cleanups (see _owner). In a development build a component's list carries the component's selector,
 * and so does the list of an effect the component created: an error about a computed names the component by it.
 * @internal
 */
export type Owner = (() => void)[] & { _c?: string | undefined };

/** What ends with something: its functions are called once each, in the order they were added */
export type Cleanups = (() => void)[];

/** Ends all that is in `cleanups`. The array is empty then, and what is added later ends at the next call. @internal */
export const __endAll = (cleanups: Cleanups): void => {
  for (const cleanup of cleanups.splice(0)) cleanup();
};

/**
 * Runs `fn` with `owner` as the owner of what it creates (with null, nothing owns it), and returns its value.
 * @internal
 */
export const __owning = <T>(owner: Owner | null, fn: () => T): T => {
  const prev = _owner;
  _owner = owner;
  try {
    return fn();
  } finally {
    _owner = prev;
  }
};

/**
 * Adds `dispose` to the cleanups of what is running now, when something is (see _owner): what a `computed()` or
 * an `effect()` does with its own, for what is made in another module (async-computed.ts).
 * @internal
 */
export const __owned = (dispose: () => void): void => {
  _owner?.push(dispose);
};

/**
 * Runs a cleanup of the app's. What it throws is reported, as a subscriber's error is, and what follows it goes on:
 * the other cleanups, the removal of the row or the page it belongs to, an effect's next run.
 * @internal
 */
export const __guarded = (cleanup: () => void): void => {
  try {
    cleanup();
  } catch (err) {
    queueMicrotask(() => {
      throw err;
    });
  }
};

/**
 * Registers `fn` to run when what is running now ends: the component whose setup or `onMount` is running, when it
 * is destroyed, or the effect whose run this is, before its next run and when it is disposed.
 *
 * @example
 * onMount: () => {
 *   window.addEventListener('resize', layout);
 *   onCleanup(() => window.removeEventListener('resize', layout));
 * },
 */
export function onCleanup(fn: () => void): void {
  if (_owner) _owner.push(() => __guarded(fn));
  else if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) {
    throw new Error(
      "[thane] onCleanup() is called while a component's setup or onMount runs, or inside an effect: here nothing would call it.",
    );
  }
}

// ─────────────────────────────────────────────────────────────
//  Computed
// ─────────────────────────────────────────────────────────────

/** What the signals that are read register with: a computed's or an effect's run. @internal */
export type Tracker = { _track: (sig: Signal<unknown>) => void };

/** @internal */
let _activeTracker: Tracker | null = null;

/** Deferred computed notifications; dropped by tree-shaking when `computed()` is never imported. */
const _computedPendingQueue: (() => void)[] = [];

/**
 * Makes `tracker` what the signals read from now on register with (null: nothing), and returns what they
 * registered with before. An async computed's (async-computed.ts): its function is followed from one `await` to
 * the next, a stretch that no callback spans.
 *
 * It stands after the two declarations above, not between them: the bundler writes those as one statement, and a
 * declaration between them, though no app without an async computed keeps it, made that two (4 B in every app
 * with a computed).
 * @internal
 */
export const __tracking = (tracker: Tracker | null): Tracker | null => {
  const before = _activeTracker;
  _activeTracker = tracker;
  return before;
};

/**
 * What a load or a save failed with, as an `Error`: `error()` of an async computed and of an action is one, so its
 * `message` can be shown. Anything else that was thrown becomes an Error's message, and is kept as its `cause`.
 *
 * @internal
 */
export const __failure = (thrown: unknown, what: string): Error =>
  thrown instanceof Error
    ? thrown
    : new Error(thrown == null ? `[thane] ${what} failed without an error` : String(thrown), { cause: thrown });

/**
 * With an `async` function, a value that is loaded: `user()` is the last value it loaded, and `undefined` until
 * the first one is in.
 *
 * It starts when it is first read, and runs again when a signal its function read has changed, wherever in the
 * function the read is: before an `await` or after one. Of two runs the newest wins: the older one's `signal` is
 * aborted, and its code stops at its next `await`. While it loads again, `user()` keeps the value it had.
 * `user.loading()` says that a run is in flight, `user.error()` is what the latest run threw, `user.reload()` runs it
 * again now, and `await user.load()` is the value for other async code: it waits for the run in flight, and rejects
 * when that fails. One created in a component's setup is disposed with the component, which aborts its run.
 * The function is written in the call, so that the build can follow it across each `await`.
 *
 * @example
 * const user = computed(async (signal) => {
 *   const response = await fetch(`/api/users/${id()}`, { signal });
 *   if (!response.ok) throw new Error(response.statusText);
 *   return (await response.json()) as User;
 * });
 * user(); // User | undefined
 */
export function computed<T>(derivation: (signal: AbortSignal) => Promise<T>): AsyncComputed<T>;
/**
 * Create a derived signal that auto-tracks dependencies and re-evaluates lazily.
 *
 * Dirty-marked by its sources and computed again on the next read, which is always fresh; a diamond
 * notifies the join once, with the final value.
 * Returned value is a ReadonlySignal with `.dispose()` to unsubscribe. One created in a component's setup is
 * disposed with the component, and one created in an effect's run before the effect runs again.
 * The function reads signals and writes none: a write in it, or in a function of the app that it calls, fails
 * the build (THANE418), and one that is made two calls deep throws in a development build.
 * Write in the handler or action that makes the change.
 * Its first value is worked out as it is made, so what the function reads is declared above it (THANE431).
 * The function can run again without a change in what it reads, so it makes no signal, computed or effect
 * (THANE432): those are made once, in the setup, a store or the run of an async computed.
 * When the function throws, a read throws its error; a subscriber, such as a template binding, keeps the last
 * value, and the error is reported after the notification unless a read was given it.
 *
 * @example
 * const firstName = signal('John');
 * const lastName = signal('Doe');
 * const fullName = computed(() => `${firstName()} ${lastName()}`);
 * fullName(); // 'John Doe'
 */
export function computed<T>(derivation: () => T): ReadonlySignal<T> & { dispose: () => void };
// The synchronous computed: the build makes an async one a call of `__ac` (async-computed.ts), so this is given
// no `signal`. The types are as wide as the two signatures above need
export function computed<T>(
  derivation: (...none: never[]) => T,
): (ReadonlySignal<T> & { dispose: () => void }) | AsyncComputed<T> {
  // Install deferred-notification flush hook on first computed creation
  _computedFlushHook ??= () => {
    if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) {
      // Counted, as the pending-signal drain is: a computed whose subscriber sets the computed's own
      // source runs this hook again from inside itself
      _enterDrain();
      try {
        while (_computedPendingQueue.length > 0) {
          const cbs = _computedPendingQueue.splice(0);
          for (let i = 0; i < cbs.length; i++) cbs[i]!();
        }
      } finally {
        _drainDepth--;
      }
      return;
    }
    while (_computedPendingQueue.length > 0) {
      const cbs = _computedPendingQueue.splice(0);
      for (let i = 0; i < cbs.length; i++) cbs[i]!();
    }
  };

  if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) {
    // Development builds: the function is on _deriving for as long as it runs, and a signal written meanwhile
    // is an error (see _refuseInComputed)
    const derive = derivation;
    const deriving: (typeof _deriving)[number] = [derive, _owner?._c];
    derivation = () => {
      _deriving.push(deriving);
      try {
        const derived = derive();
        // The build compiles `computed(async …)` into an async computed. This one it could not see for one (a
        // function it has no type for), and its value would be the promise
        if (derived instanceof Promise) {
          derived.catch(() => {});
          throw new Error(
            '[thane] A promise is what ' +
              _named(deriving) +
              ' returned, and the build did not compile it into an async computed. Write the function in the ' +
              'call, `computed(async (signal) => …)`, or give it a type the build can read.',
          );
        }
        return derived;
      } finally {
        _deriving.pop();
      }
    };
  }

  let value: T = undefined as T;
  let dirty = true;
  let disposed = false;
  let error: unknown = undefined;
  // 0 while the last evaluation gave a value. Once it threw: 1 until the error has been given to someone, then 2.
  // A read throws it. Subscribers are given a value, the last one there was, so an error that only they were
  // told of is reported when their notification is over (reportUnread)
  let failed = 0;
  // Dep map: signal → unsubscribe fn (supports O(1) differential updates)
  const depUnsubs = new Map<Signal<unknown>, () => void>();
  // Subscriber slots, kept like a signal's (sharedSubscribe, _compact); notification stays separate
  const slots: Slots<T> = { _s: [], _nc: 0, _nn: 0 };
  // The write count when the value was computed: read inside a notification pass or a batch()
  // function, where a dependency may have changed without notifying yet, a computed whose count is
  // behind computes again, so the read is fresh
  let computedAt = -1;
  // The value the subscribers were last given: a change is measured against it, not against the
  // value, which a fresh read may already have updated
  let notified: T = undefined as T;
  // Whether a read was given another value since: in a batch() that writes, reads and takes the write back, what
  // read it is to hear of the value it has now, though that is the one the subscribers were last given
  let shown = false;

  // Deps set populated during evaluation (null outside evaluate)
  let _evalDeps: Set<Signal<unknown>> | null = null;
  const tracker = {
    _track: (sig: Signal<unknown>) => {
      _evalDeps!.add(sig);
    },
  };

  /**
   * Mark dirty and schedule notification: a source tells it inside a notification (a signal's, or another
   * computed's), and its own waits on the computed pending queue until that one has ended.
   */
  let pendingNotify = false;
  const markDirty = () => {
    if (disposed) return;
    dirty = true;
    if (slots._s.length !== slots._nn && !pendingNotify) {
      pendingNotify = true;
      _computedPendingQueue.push(notifyIfChanged);
    }
  };

  /**
   * Re-evaluate, and notify the subscribers when the value is not the one they were last given.
   *
   * All of it is one notification. The function's reads are fresh in it: a computed it reads may have a source that
   * has not notified yet, the second signal of a batch(). And a subscriber's write waits until every subscriber has
   * run, as it does for a signal's subscribers. Notified at once, the write ended a notification of its own, and
   * what waited ran inside the subscriber that wrote: an effect, or this computed again, so that a keyed list was
   * reconciled in the middle of its own update.
   */
  const notifyIfChanged = () => {
    pendingNotify = false;
    const subscribers = slots._s;
    const len = subscribers.length;
    if (disposed || len === slots._nn) return;
    _notificationDepth++;
    if (dirty || computedAt !== _writes) evaluate();
    if (failed || shown || !Object.is(notified, value)) {
      notified = value;
      shown = false;
      slots._nc++;
      for (let i = 0; i < len; i++) {
        const cb = subscribers[i];
        if (cb) {
          try {
            cb(value);
          } catch (err) {
            queueMicrotask(() => {
              throw err;
            });
          }
        }
      }
      if (--slots._nc === 0 && slots._nn > 0) _compact(slots);
    }
    if (!--_notificationDepth && _pendingSignals.size) _flushPending();
    if (failed === 1) queueMicrotask(reportUnread);
  };

  /** Reports the error of an evaluation that no read has thrown, the way a subscriber's error is reported */
  const reportUnread = () => {
    if (failed === 1) {
      failed = 2;
      throw error;
    }
  };

  /**
   * Evaluate with differential dependency tracking.
   *
   * Diffs old deps against newly-tracked deps — only subscribes/unsubscribes
   * the delta. When the dep set is stable (common case), this is O(0) work.
   */
  const evaluate = () => {
    computedAt = _writes;
    const newDeps = new Set<Signal<unknown>>();
    _evalDeps = newDeps;
    const prev = _activeTracker;
    _activeTracker = tracker;
    try {
      value = derivation();
      failed = 0;
    } catch (err) {
      error = err;
      failed = 1;
    } finally {
      dirty = false;
      _activeTracker = prev;
      _evalDeps = null;
    }
    if (disposed) return;

    // Subscribe to newly-added deps
    for (const dep of newDeps) {
      if (!depUnsubs.has(dep)) {
        depUnsubs.set(dep, dep.subscribe(markDirty, true));
      }
    }
    // Unsubscribe from removed deps
    for (const [dep, unsub] of depUnsubs) {
      if (!newDeps.has(dep)) {
        unsub();
        depUnsubs.delete(dep);
      }
    }
  };

  // Initial evaluation
  evaluate();
  notified = value;

  // The computed signal function — read-only
  const fn = (() => {
    if (disposed) return value;

    // Register with parent tracker (computed / effect) if one exists
    const parentTracker = _activeTracker;
    if (parentTracker !== null) {
      // Create a temporary signal-like object for tracking
      parentTracker._track(fn as unknown as Signal<unknown>);
    }

    if (dirty || (_notificationDepth > 0 && computedAt !== _writes)) {
      evaluate();
    }
    if (!Object.is(notified, value)) shown = true;
    if (failed) {
      failed = 2;
      throw error;
    }
    return value;
  }) as unknown as ReadonlySignal<T> & { dispose: () => void };

  // Subscribe method — mimics signal.subscribe interface
  fn.subscribe = (cb: (val: T) => void, skipInitial?: boolean): (() => void) => {
    // While nothing follows, the value can change without `notified` knowing. The first to follow starts from
    // the value as it is now, which it reads as it subscribes (a binding before, a when() after): a change is
    // measured against that, or a change back to what the last followers were given would be told to no one
    const first = slots._s.length === slots._nn;
    const unsubscribe = (sharedSubscribe<T>).call(slots as SignalInternal<T>, cb, true);
    if (first || !skipInitial) {
      // Re-evaluate if dirty before calling subscriber
      if (dirty && !disposed) evaluate();
      // Those that follow already are still to be told of a change that waits
      if (first) {
        notified = value;
        shown = false;
      }
    }
    if (!skipInitial) {
      if (failed) {
        failed = 2;
        // Clean up the subscriber before throwing so no orphan subscription leaks.
        // The caller catches the error and knows the subscribe failed cleanly.
        unsubscribe();
        throw error;
      } else {
        cb(value);
      }
    }
    return unsubscribe;
  };

  // Dispose method — unsubscribe from all dependencies
  fn.dispose = () => {
    disposed = true;
    for (const unsub of depUnsubs.values()) unsub();
    depUnsubs.clear();
    slots._s.length = 0;
    slots._nn = 0;
  };
  _owner?.push(fn.dispose);

  return fn;
}

// ─────────────────────────────────────────────────────────────
//  Effect
// ─────────────────────────────────────────────────────────────

/** The effects a dependency notified, each to run when the outermost notification ends. */
const _effectQueue: (() => void)[] = [];

/**
 * The flush hook once an effect exists (see _computedFlushHook): it runs what waits for the end of a
 * notification, the computeds' notifications first and then the effects. An effect's run may write, which
 * queues more of both, so it goes on until none is left.
 */
function _flushWaiting(): void {
  if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) {
    // The same drain, counted as the computeds' hook is (development builds): an effect that writes what it
    // reads runs this again from inside itself
    _enterDrain();
    try {
      while (_computedPendingQueue.length + _effectQueue.length)
        for (const cb of (_computedPendingQueue.length ? _computedPendingQueue : _effectQueue).splice(0)) cb();
    } finally {
      _drainDepth--;
    }
    return;
  }
  while (_computedPendingQueue.length + _effectQueue.length)
    for (const cb of (_computedPendingQueue.length ? _computedPendingQueue : _effectQueue).splice(0)) cb();
}

/**
 * Auto-tracked side effect that re-runs when any read signal changes.
 * Returns a dispose function. What a run creates goes before the next run and when the effect is disposed: its
 * `onCleanup()` functions are run, and its computeds, linked signals and effects are disposed. What the function
 * returns is not used. An effect created in a component's setup is disposed with the component. One that only
 * copies a value read from a signal into a signal of the setup is a `linked()` signal instead (THANE417).
 *
 * A run after the first waits until the write that caused it has notified its subscribers, so the effect reads
 * what they wrote, and a `batch()` that changes several of the signals it reads runs it once.
 *
 * @example
 * const name = signal('world');
 * const dispose = effect(() => console.log(`Hello, ${name()}!`));
 * name('Thane'); // logs: "Hello, Thane!"
 * dispose();
 *
 * effect(() => {
 *   const id = setInterval(tick, delay());
 *   onCleanup(() => clearInterval(id));
 * });
 */
export function effect(fn: () => void): () => void {
  _computedFlushHook = _flushWaiting;
  // What the current run made, run before the next run and on dispose: first what the run created (its
  // onCleanup() functions, its computeds' and effects' disposes), then its dependencies' unsubscribes
  const unsubs: Owner = [];
  if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) unsubs._c = _owner?._c;
  let disposed = false;
  // The count of writes when the last run started
  let ranAt = -1;

  // Reusable tracking objects
  const deps = new Set<Signal<unknown>>();
  const tracker = {
    _track: (sig: Signal<unknown>) => {
      deps.add(sig);
    },
  };

  const stop = () => {
    for (let i = 0; i < unsubs.length; i++) unsubs[i]!();
    unsubs.length = 0;
  };

  const run = () => {
    if (disposed) return;
    ranAt = _writes;
    stop();

    // Track new deps
    deps.clear();
    const prev = _activeTracker;
    _activeTracker = tracker;
    try {
      __owning(unsubs, fn);
    } catch (err) {
      // Surface error without killing the effect — re-subscription below
      // keeps it alive for recovery on next dependency change
      queueMicrotask(() => {
        throw err;
      });
    } finally {
      _activeTracker = prev;
    }
    // Disposed by its own run: what the run made goes now
    if (disposed) return stop();

    // Subscribe to tracked deps (MUST run even after error)
    for (const dep of deps) {
      unsubs.push(dep.subscribe(wait, true));
    }
  };

  /** A dependency notified: the effect runs when the outermost notification has ended (see _flushWaiting). */
  const wait = () => {
    _effectQueue.push(rerun);
  };
  /**
   * The first run, and each a dependency asked for. Nothing was written since the last run started when a second
   * dependency of one batch asks, or the same one twice: that run read every value there is, and this one is left
   * out. A write inside the run waits for its end, as a subscriber's does: by then the effect follows what it read,
   * and one that wrote what it had read runs again.
   */
  const rerun = () => {
    if (ranAt === _writes) return;
    _notificationDepth++;
    try {
      run();
    } finally {
      if (!--_notificationDepth) _flushPending();
    }
  };

  rerun();

  const dispose = (): void => {
    disposed = true;
    stop();
  };
  _owner?.push(dispose);
  return dispose;
}

/**
 * A binding the compiler cannot follow by reading its expression, such as one that calls a function of another
 * file: `fn` runs now, and again when a signal it read has changed. It is an effect, so it runs after the
 * subscribers of what it reads, once for a batch. The bindings it is one of dispose it, with their component,
 * branch or row: the setup or the effect that happens to be running owns nothing of it.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export const __track = (fn: () => void): (() => void) => __owning(null, () => effect(fn));

// ─────────────────────────────────────────────────────────────
//  Untrack
// ─────────────────────────────────────────────────────────────

/**
 * Read signals without tracking. Use inside computed/effect
 * to avoid creating a dependency.
 *
 * @example
 * const display = computed(() => {
 *   const labelText = untrack(() => label());
 *   return `${labelText}: ${count()}`;
 * });
 */
export function untrack<T>(fn: () => T): T {
  const prev = _activeTracker;
  _activeTracker = null;
  try {
    return fn();
  } finally {
    _activeTracker = prev;
  }
}

// ─────────────────────────────────────────────────────────────
//  Linked
// ─────────────────────────────────────────────────────────────

/**
 * A signal that starts from a computation: it holds the function's value, takes a write like any signal, and
 * holds the function's value again once a signal the function read has changed. A form field that starts from
 * loaded data is one, and so is a selection that goes back to the first item when its list changes.
 *
 * It is a `Signal`, so `bind:value` and a child's signal prop take it. A read is always current: inside a
 * `batch()`, a source written before it is read has already given it the function's value, and a write made
 * after a source changed stays. The function reads signals and writes none, as a computed's does. One created in
 * a component's setup stops following its sources with the component; `dispose()` stops another, which is a plain
 * signal from then on.
 *
 * @example
 * const name = linked(() => user()?.name ?? ''); // the loaded name
 * name('Ada'); // what was typed over it
 * // when user() changes (another id, a reload after a save), name() is the loaded name again
 */
export const linked = <T>(derivation: () => T): Signal<T> & { dispose: () => void } => {
  if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) {
    // Development builds: a signal written while the function runs is an error, as in a computed
    const derive = derivation;
    const deriving: (typeof _deriving)[number] = [derive, _owner?._c, 1];
    derivation = () => {
      _deriving.push(deriving);
      try {
        return derive();
      } finally {
        _deriving.pop();
      }
    };
  }

  // Each signal the function read when it last ran: the value it had, and what stops following it
  const sources = new Map<Signal<unknown>, [value: unknown, stop: () => void]>();
  let reads: Set<Signal<unknown>> = new Set();
  const tracker: Tracker = { _track: (source) => reads.add(source) };
  let disposed = false;

  /** What a source holds: its value, or the error it throws (a computed's) */
  const held = (source: Signal<unknown>): unknown => {
    try {
      return untrack(source);
    } catch (err) {
      return err;
    }
  };

  /**
   * Runs the function: its value. The signals it read are the ones followed from here on, also when it threw: one
   * of them is what will let it run.
   */
  const derive = (): T => {
    const read = (reads = new Set());
    const before = _activeTracker;
    _activeTracker = tracker;
    try {
      return derivation();
    } finally {
      _activeTracker = before;
      for (const [source, entry] of sources) {
        if (!read.has(source)) {
          entry[1]();
          sources.delete(source);
        }
      }
      for (const source of read) {
        const entry = sources.get(source);
        if (entry) entry[0] = held(source);
        else if (!disposed) sources.set(source, [held(source), source.subscribe(sync, true)]);
      }
    }
  };

  /** Whether a signal the function read no longer holds the value it had */
  const stale = (): boolean => {
    for (const [source, entry] of sources) if (!Object.is(held(source), entry[0])) return true;
    return false;
  };

  /** A signal's write, without the check for a write in a computed: this one is the signal's own */
  const write = (value: T): void => {
    if (!Object.is(fn._v, value)) {
      fn._v = value;
      _writes++;
      if (_notificationDepth) _pendingSignals.add(fn as unknown as SignalInternal<unknown>);
      else _notifySubscribers(fn);
    }
  };

  /** A source has changed: the function's value again */
  const sync = (): void => {
    if (stale()) write(derive());
  };

  const fn = function linkedFunction(newValue?: T): T {
    if (arguments.length === 0) {
      const active = _activeTracker;
      if (active !== null) active._track(fn as unknown as Signal<unknown>);
      // A source may have changed without having notified yet: in a batch(), or for a subscriber that runs
      // before this signal has heard. The read is of the function's value all the same
      if (_notificationDepth) sync();
      return fn._v;
    }

    if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) _refuseInComputed();

    // A write is over the function's value as it is now: a source that changed before it does not undo it
    if (_notificationDepth && stale()) derive();
    write(newValue!);
    return fn._v;
  } as SignalInternal<T> & { dispose: () => void };

  fn._v = derive();
  fn._s = [];
  fn._nc = 0;
  fn._nn = 0;
  fn.subscribe = sharedSubscribe;
  fn.dispose = () => {
    disposed = true;
    for (const entry of sources.values()) entry[1]();
    sources.clear();
  };
  _owner?.push(fn.dispose);

  return fn;
};
