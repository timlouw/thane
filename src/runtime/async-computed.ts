/**
 * The async computed: what the build makes of `computed(async (signal) => …)`.
 *
 * A module of its own, which only an app with an async computed bundles: the compiler turns the call into `__ac`,
 * imported from 'thane/runtime', and nothing else in the runtime reads this file.
 *
 * A run:
 *   - It starts when the computed is first read (its value, `loading()`, `error()`, `load()` or a subscription to
 *     one of them). A signal the run read that changes asks for the next run, which starts when the notification
 *     is over, once for however many of its signals changed; when nothing follows the computed it waits for the
 *     next read, so data that nobody reads is not fetched
 *   - The compiler writes each `await x` of the function as `run.a(await run.p(x))`, and the body inside
 *     `try { … } finally { run.p() }`: `p` ends the tracking before the function yields, and `a` starts it again
 *     when the function resumes. So a signal read after an `await` is one the computed follows
 *   - The newest run wins. A run that is overtaken has its `signal` aborted, and `a` throws that abort where the
 *     run resumes, so none of its code after the `await` runs: a `catch` of the function starts with `run.a()`
 *     too, and does not handle the abort. What the run ends with is dropped
 *
 * The state is three signals: the value, `loading` and `error`. They are written in an order that shows no state
 * that never was: a new run says `loading` before it clears the error, and a run that ends gives its value or its
 * error before `loading` is false.
 *
 * Whether a run has ever given a value is `_l` on the computed, which is written before the value. The compiled
 * `when(user, ready, { loading, failed })` reads it: `ready` is shown for a value that has loaded, whatever the
 * value is (`null`, `0` and `''` are values), and `loading` until then.
 *
 * `_l` is 2 while the value answers what the computed asks, and 1 from the moment a signal it read changes until
 * the next value. A run that fails while it is 2 read the same thing again (`reload()`, or the reload after an
 * action): what is on screen is still the latest answer there is, so `ready` stays and `error()` says that the
 * read failed. A run that fails while it is 1 was asked for something else, and `failed` takes `ready`'s place.
 *
 * A value that loaded is written through `_w` on the computed, which is the value's signal. An action that puts an
 * optimistic value over the computed replaces it (action.ts), so that what loaded is shown with those values over
 * it, in one write.
 */
import { signal, __failure, __owned, __owning, __tracking, __writeNow, type Slots, type Tracker } from './signal.js';
import type { AsyncComputed, ReadonlySignal, Signal } from './types.js';

/** One run of an async computed, as its compiled function holds it */
export interface AsyncRun {
  /** Ends the tracking, before the function yields and when it ends, and returns what it is given */
  p: <V = void>(awaited?: V) => V;
  /** Starts the tracking again where the function resumes, and returns what it is given; throws the abort of a run that was overtaken */
  a: <V = void>(resumed?: V) => V;
}

/** Whether anything subscribes to the signal */
const followed = (source: unknown): boolean => (source as Slots<unknown>)._s.length > (source as Slots<unknown>)._nn;

/**
 * An async computed. `make` is given a run and returns the function for it, which takes the run's `AbortSignal`:
 * the compiler writes `computed(async (signal) => …)` as `__ac((run) => async (signal) => …)`.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export const __ac = <T>(make: (run: AsyncRun) => (signal: AbortSignal) => Promise<T>): AsyncComputed<T> => {
  const value = signal<T | undefined>(undefined);
  // True from the start: the first read starts the run, so nothing has seen the computed while none was in flight
  const loading = signal(true);
  const error = signal<Error | undefined>(undefined);
  // Written when a run is asked for. An async computed that awaits this one's `load()` follows it, and so runs
  // again when this one does, not when this one's value arrives: that it is waiting for
  const asked = signal<unknown>(0);
  // 0: a run is to start, at the next read. 1: a run is in flight. 2: the latest run gave a value. 3: it threw
  let state = 0;
  // 1 from the moment a signal the run read has changed to the end of that turn, when the run it asks for starts:
  // another of its signals may change in the same turn, and what reads the computed until then starts no run, which
  // the next change would overtake. 2 once something has read it since. 0 otherwise
  let turn = 0;
  // What the latest run ended with: its value, or what it threw
  let result: unknown;
  let disposed = false;
  let controller: AbortController | undefined;
  // The calls of `load()` that wait for the run in flight: each promise's resolve and reject
  const waiters: [(loaded: T) => void, (thrown: unknown) => void][] = [];
  // The signals the run has read, each with its unsubscribe
  const deps = new Map<Signal<unknown>, () => void>();

  const unfollow = (): void => {
    for (const unsubscribe of deps.values()) unsubscribe();
    deps.clear();
  };

  /**
   * A run is asked for: the one in flight is overtaken, and the next read, or `start()`, starts another. `write`
   * is how the state is written: as any signal is, or at once (see `stale`)
   */
  const renew = (write: <V>(target: Signal<V>, next: V) => void = (target, next) => void target(next)): void => {
    if (state) {
      controller!.abort();
      // Written while the state says a run is in flight: a subscriber that reads the computed as these notify
      // it starts none
      state = 1;
      write(loading, true);
      write(error, undefined);
      write(asked, []);
      state = 0;
    }
  };

  /**
   * A signal the run read has changed. This runs in that signal's notification, among its other subscribers, and
   * the state's subscribers are told inside it, not after it. A binding that the same signal notifies later may
   * be in a branch of `when(!user.loading() && user(), (u) => …)`: told at once, the `when()` has taken the
   * branch away by then. Told after, the binding ran first and read `loading()` as true where its branch stood
   * on its being false, so `u` was `false` in it
   */
  const stale = (): void => {
    if (state) {
      renew(__writeNow);
      // After the writes: the error is cleared by now, so nothing on the page changes with this
      if (computed._l) computed._l = 1;
      turn = 1;
      queueMicrotask(() => {
        const read = turn > 1 || waiters.length > 0;
        turn = 0;
        if (!state && (read || followed(value) || followed(loading) || followed(error) || followed(asked))) start();
      });
    }
  };

  const tracker: Tracker = {
    _track: (source) => {
      if (!deps.has(source)) deps.set(source, source.subscribe(stale, true));
    },
  };

  /** The run that `ended` controls has ended, with a value or with what it threw */
  const settle = (ended: AbortController, failed: boolean, outcome: unknown): void => {
    // Overtaken, or disposed
    if (ended.signal.aborted) return;
    state = failed ? 3 : 2;
    result = outcome;
    const awaited = waiters.length;
    if (failed) error(outcome as Error);
    else {
      computed._l = 2;
      computed._w(outcome as T);
    }
    // One of these writes' subscribers may have changed a signal the run read (a page past the last one): another
    // run is asked for, which ends the loading and is what a `load()` waits for
    if (state < 2) return;
    loading(false);
    for (const waiter of waiters.splice(0)) waiter[failed ? 1 : 0](outcome as never);
    // A failure that nothing shows and nothing waits for is reported, as an error nothing catches is. What shows
    // it may be put on the page by the writes above (a branch that the end of loading opens), so it is looked
    // for after them. It is the failure of a computed that something follows, its value or its loading. One that
    // nothing follows at all misleads nobody: a page that was left while it loaded, an entry of a cache that is
    // not on screen. Its failure stays in `error()` for what follows it next
    if (failed && !awaited && !followed(error) && (followed(value) || followed(loading))) {
      queueMicrotask(() => {
        throw outcome;
      });
    }
  };

  const start = (): void => {
    state = 1;
    unfollow();
    // Only the newest run ends with a value, however it came to start
    controller?.abort();
    const control = (controller = new AbortController());
    // What the signals registered with before the run's tracking started, while it is on
    let outer: Tracker | null = null;
    let tracking = false;
    const run: AsyncRun = {
      p: (awaited) => {
        if (tracking) {
          tracking = false;
          __tracking(outer);
        }
        return awaited!;
      },
      a: (resumed) => {
        control.signal.throwIfAborted();
        if (!tracking) {
          tracking = true;
          outer = __tracking(tracker);
        }
        return resumed!;
      },
    };
    new Promise<T>((resolve) => {
      run.a();
      try {
        // Nothing owns what the function creates: it runs on after whatever read the computed first
        resolve(__owning(null, () => make(run)(control.signal)));
      } finally {
        // A function that the compiler did not rewrite is followed up to here, its first `await`
        run.p();
      }
    }).then(
      (loaded) => settle(control, false, loaded),
      (thrown) => settle(control, true, __failure(thrown, 'An async computed')),
    );
  };

  /** Something reads the computed: a run that is to start does so, now or as the turn ends */
  const wanted = (): void => {
    if (turn) turn = 2;
    else if (!state) start();
  };

  /** A signal of the state as the computed exposes it: reading it, or subscribing to it, starts the first run */
  const reader = <V>(source: Signal<V>): ReadonlySignal<V> => {
    const read = (() => {
      wanted();
      return source();
    }) as ReadonlySignal<V>;
    read.subscribe = (callback, skipInitial) => {
      wanted();
      return source.subscribe(callback, skipInitial);
    };
    return read;
  };

  const computed = reader(value) as AsyncComputed<T> & { _l?: 1 | 2; _w: (loaded: T) => void };
  computed._w = value;
  computed.loading = reader(loading);
  computed.error = reader(error);
  computed.reload = () => {
    if (!disposed) {
      renew();
      start();
    }
  };
  computed.load = () => {
    wanted();
    asked();
    return new Promise<T>((resolve, reject) => {
      if (state > 1) (state > 2 ? reject : resolve)(result as never);
      else waiters.push([resolve, reject]);
    });
  };
  computed.dispose = () => {
    disposed = true;
    unfollow();
    (controller ??= new AbortController()).abort();
    // A run that was to start or in flight ends as aborted: a `load()` of it rejects, and nothing starts another
    if (state < 2) {
      state = 3;
      result = controller.signal.reason;
      for (const waiter of waiters.splice(0)) waiter[1](result);
    }
  };
  __owned(computed.dispose);

  return computed;
};
