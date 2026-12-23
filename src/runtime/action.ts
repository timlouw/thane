/**
 * Actions: `action(async (…) => …)` for a change that is saved, and the optimistic values an action shows over an
 * async computed.
 *
 * A module of its own, which only an app that imports `action` bundles; and of it, an app whose actions give no
 * optimistic value bundles `action` alone.
 *
 * A call of an action:
 *   - Runs the function. `pending()` is true until every call has ended, and `error()` is what a call threw,
 *     until the next call starts: a call that ends well does not clear what another one threw. The call's own
 *     promise never rejects: it is `true` when the function finished and `false` when it threw
 *   - Is not followed: a signal the function reads is not one of the effect that called the action
 *
 * An optimistic value, `user.optimistic(next)` in the function:
 *   - The compiler writes it as `_o(user, next)`, and `const _o = __opt();` where the function starts: `_o` is the
 *     call's own, so a value is known for the call that made it, after any `await` of the function
 *   - The values over a computed are kept in the order they were made, and what the computed shows is each of them
 *     applied over the value it loaded. One made before the first value has loaded is applied when that is in
 *   - A call that throws takes its values away. A call that returns reloads each computed it put a value over,
 *     and its values stay until that computed has loaded a value again: what is shown goes from the optimistic
 *     value to the loaded one in one write, with no other value between them
 *   - A value given with a key, `cart.optimistic(next, { key: id })`, takes the place of the value shown for that
 *     key, whichever call gave it: of two saves of one line in flight the later choice is what shows, in whatever
 *     order they end. The earlier value is kept under it until the later call returns: when that call throws, the
 *     earlier choice, whose save is still in flight, shows again
 */
import { signal, __failure, __guarded, __tracking } from './signal.js';
import type { Action, AsyncComputed } from './types.js';

/**
 * False in a production build (`thane build --prod` defines it), which leaves the development checks
 * out. Undefined everywhere else, which keeps them.
 */
declare const __THANE_DEV__: boolean | undefined;

/** A call of an action, as its function finds it while it starts */
interface Call {
  /** Ends the call's optimistic values, once it has given one: `failed` says the function threw */
  e?: (failed: boolean) => void;
}

/** The call whose function is starting */
let starting: Call | undefined;

/**
 * An action: a function that changes something and saves it. `const rename = action(async (name: string) => { … })`
 * is called as the function is, `rename('Ada')`, and a call never rejects: `await rename('Ada')` is `true` when the
 * function finished and `false` when it threw. `rename.pending()` says a call is in flight, and `rename.error()`
 * is what a call threw, until the next call starts.
 *
 * In the function, `user.optimistic(next)` shows a value over the async computed `user` at once: the value the
 * save is expected to give. When the function throws, the value is removed. When it returns, `user` reloads, and
 * the value stays until what it loaded is in.
 */
export const action = <A extends unknown[]>(run: (...args: A) => Promise<unknown>): Action<A> => {
  const pending = signal(false);
  const error = signal<Error | undefined>(undefined);
  // The calls in flight
  let calls = 0;

  const act = ((...args: A) => {
    const call: Call = {};
    const end = (failed: boolean, thrown?: unknown): boolean => {
      call.e?.(failed);
      // An `error()` that is not `undefined` is a call that failed, whatever it threw
      if (failed) error(__failure(thrown, 'An action'));
      if (!--calls) pending(false);
      return !failed;
    };

    calls++;
    pending(true);
    error(undefined);
    // The function starts untracked, and finds this call
    const outer = __tracking(null);
    const before = starting;
    starting = call;
    // A function that throws before it returns its promise has failed as one that rejects has
    const ending = (async () => run(...args))();
    starting = before;
    __tracking(outer);
    return ending.then(
      () => end(false),
      (thrown) => end(true, thrown),
    );
  }) as Action<A>;
  act.pending = pending;
  act.error = error;
  return act;
};

/**
 * What makes an optimistic value of the value under it, the call that gave it (0 once that call has returned), and
 * the key it was given with, if any
 */
type Entry = [apply: (current: unknown) => unknown, by: unknown, key?: string | number];

/** The optimistic values over an async computed, in the order they were given, and what shows its loaded value under them */
type Layer = [entries: Entry[], show: (given?: Entry) => void];

/** An async computed as its own module and this one know it (async-computed.ts) */
type Layered = AsyncComputed<unknown> & { _l?: 1 | 2; _w: (loaded: unknown) => void; _o?: Layer };

/** `x.optimistic(next, options)` as the function of an action is compiled to call it: `_o(x, next, options)` */
export type Optimistic = <T>(
  computed: AsyncComputed<T> | undefined,
  next: T | ((current: T) => T),
  options?: { key: string | number },
) => void;

/** Takes the values that `by` gave out of the list */
const drop = (entries: Entry[], by: unknown): void => {
  for (let i = entries.length; i--;) if (entries[i]![1] === by) entries.splice(i, 1);
};

/**
 * The optimistic values of the call whose function is starting: what `user.optimistic(next)` in the function is
 * compiled to call, as `_o(user, next)`.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export const __opt = (): Optimistic => {
  // The async computeds this call has put a value over
  const over = new Set<Layered>();
  let ended = false;
  const optimistic = ((computed: Layered | undefined, next: unknown, options?: { key: string | number }) => {
    // After the call has ended nothing would take the value away again: it is not shown
    if (ended) {
      if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) {
        throw new Error(
          '[thane] `optimistic()` ran after its action had ended, so its value is not shown. ' +
            'Call it before the action returns: `await` what the action starts.',
        );
      }
      return;
    }
    // `user?.optimistic(next)` of a computed that is not there
    if (!computed) return;
    // From its first optimistic value on, the computed writes what it loads through them
    if (!computed._o) {
      const entries: Entry[] = [];
      const write = computed._w;
      // What the computed loaded last: the value of its signal as long as nothing is over it
      let loaded = (write as unknown as { _v: unknown })._v;
      const show = (given?: Entry): void => {
        if (computed._l) {
          let shown = loaded;
          entries.forEach((entry, i) => {
            // A value with a key shows as long as no later value has that key
            if (entry.length > 2 && entries.some((later, j) => j > i && later[2] === entry[2])) return;
            // What the function of the value just given throws is its action's failure. One given before may no longer
            // fit what is under it (its row is gone): that is reported, and the others show
            if (entry === given) shown = entry[0](shown);
            else __guarded(() => (shown = entry[0](shown)));
          });
          write(shown);
        }
      };
      computed._w = (value) => {
        loaded = value;
        // What a call that returned was showing is in the value that loaded after it
        drop(entries, 0);
        show();
      };
      computed._o = [entries, show];
    }
    const entries = computed._o[0];
    const apply = typeof next === 'function' ? (next as Entry[0]) : () => next;
    // With a key it is the later choice for that key, and the one that shows (see show)
    const entry: Entry = options ? [apply, optimistic, options.key] : [apply, optimistic];
    entries.push(entry);
    over.add(computed);
    computed._o[1](entry);
  }) as Optimistic;

  starting!.e = (failed) => {
    ended = true;
    for (const computed of over) {
      const [entries, show] = computed._o!;
      if (failed) {
        drop(entries, optimistic);
        show();
      } else {
        for (let i = entries.length; i--;) {
          const entry = entries[i]!;
          if (entry[1] === optimistic) {
            entry[1] = 0;
            // A value with a key was the later choice for it, and its save is in: an earlier one, whose call may
            // still be in flight, is not shown again, whichever of them the computed loads first
            if (entry.length > 2) {
              for (let j = i; j--;) {
                if (entries[j]![2] === entry[2]) {
                  entries.splice(j, 1);
                  i--;
                }
              }
            }
          }
        }
        computed.reload();
      }
    }
  };
  return optimistic;
};
