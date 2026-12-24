/**
 * The async computed, as the build compiles it: `computed(async (signal) => …)` is a call of `__ac` whose function
 * takes its run, with each `await x` written `run.a(await run.p(x))` and the body inside
 * `try { … } finally { run.p() }` (src/compiler/plugins/async-computed is what writes it so). These tests write
 * that form by hand. The browser tests are e2e/tests/findings.spec.ts.
 */
import { describe, expect, test } from 'bun:test';
import { ASYNC_KEPT, ASYNC_LOADED } from '../contracts/index.js';
import { __ac } from './async-computed.js';
import { __owning, batch, computed, effect, signal, type Owner } from './signal.js';

/** Every promise that is settled has run what waits for it */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A promise a test settles by hand */
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/** Runs `fn`, and returns the errors that were thrown for nothing to catch meanwhile */
const reported = async (fn: () => Promise<void>): Promise<unknown[]> => {
  const original = globalThis.queueMicrotask;
  const errors: unknown[] = [];
  globalThis.queueMicrotask = (callback: () => void) =>
    original(() => {
      try {
        callback();
      } catch (error) {
        errors.push(error);
      }
    });
  try {
    await fn();
  } finally {
    globalThis.queueMicrotask = original;
  }
  return errors;
};

describe('an async computed starts when it is first read', () => {
  test('nothing runs until a read, which gives undefined and then the value', async () => {
    let runs = 0;
    const user = __ac(() => async () => {
      runs++;
      return 'Ada';
    });
    await settled();
    expect(runs).toBe(0);

    expect(user()).toBeUndefined();
    expect(runs).toBe(1);
    await settled();
    expect(user()).toBe('Ada');
    expect(runs).toBe(1);
  });

  test('loading() is true from the first read to the end of the run', async () => {
    const request = deferred<string>();
    const user = __ac((run) => async () => {
      try {
        return run.a(await run.p(request.promise));
      } finally {
        run.p();
      }
    });
    const seen: boolean[] = [];
    user.loading.subscribe((loading) => seen.push(loading));
    expect(seen).toEqual([true]);
    expect(user.loading()).toBe(true);

    request.resolve('Ada');
    await settled();
    expect(seen).toEqual([true, false]);
    expect(user.loading()).toBe(false);
    expect(user.error()).toBeUndefined();
  });

  test('a read of loading() or error(), a load() and a subscription each start it', async () => {
    const starts: string[] = [];
    const make = (name: string) =>
      __ac(() => async () => {
        starts.push(name);
        return name;
      });
    make('loading').loading();
    make('error').error();
    void make('load').load();
    make('subscribe').subscribe(() => {}, true);
    make('loading.subscribe').loading.subscribe(() => {}, true);
    make('error.subscribe').error.subscribe(() => {}, true);
    make('never read');
    await settled();
    expect(starts).toEqual(['loading', 'error', 'load', 'subscribe', 'loading.subscribe', 'error.subscribe']);
  });

  test('a subscriber is given the value when it arrives', async () => {
    const user = __ac(() => async () => 'Ada');
    const seen: (string | undefined)[] = [];
    user.subscribe((value) => seen.push(value));
    await settled();
    expect(seen).toEqual([undefined, 'Ada']);
  });

  test('a computed that reads it starts it, and follows it', async () => {
    const user = __ac(() => async () => ({ name: 'Ada' }));
    const name = computed(() => user()?.name ?? 'nobody');
    expect(name()).toBe('nobody');
    await settled();
    expect(name()).toBe('Ada');
  });
});

describe('an async computed follows every signal its function reads', () => {
  test('a signal read after an await is followed', async () => {
    const id = signal(1);
    const region = signal('eu');
    const calls: string[] = [];
    const user = __ac((run) => async () => {
      try {
        const found = run.a(await run.p(Promise.resolve(id())));
        const where = region();
        calls.push(`${found} ${where}`);
        return `${found} ${where}`;
      } finally {
        run.p();
      }
    });
    user.subscribe(() => {}, true);
    await settled();
    expect(user()).toBe('1 eu');

    region('us');
    await settled();
    expect(user()).toBe('1 us');
    id(2);
    await settled();
    expect(user()).toBe('2 us');
    expect(calls).toEqual(['1 eu', '1 us', '2 us']);
  });

  test("a new run is said inside the notification that asked for it: before that signal's later subscribers", async () => {
    const id = signal(1);
    const user = __ac((run) => async () => {
      try {
        return `user ${id()}`;
      } finally {
        run.p();
      }
    });
    const order: string[] = [];
    // Subscribes to the state first, as a when() does that stands on it, and so starts the first run
    user.loading.subscribe((loading) => order.push(`loading ${loading}`), true);
    await settled();
    // Subscribes to the signal after the run has: a binding in the branch that the end of loading opened
    id.subscribe(() => order.push(`binding, loading ${user.loading()}`), true);
    order.length = 0;
    id(2);
    expect(order).toEqual(['loading true', 'binding, loading true']);
    await settled();
    expect(user()).toBe('user 2');
  });

  test('a signal read after two awaits, in a second stretch, is followed too', async () => {
    const a = signal('a');
    const c = signal('c');
    const user = __ac((run) => async () => {
      try {
        const first = run.a(await run.p(Promise.resolve(a())));
        const second = run.a(await run.p(Promise.resolve('b')));
        return first + second + c();
      } finally {
        run.p();
      }
    });
    user.subscribe(() => {}, true);
    await settled();
    expect(user()).toBe('abc');
    c('C');
    await settled();
    expect(user()).toBe('abC');
  });

  test('signals that one batch changes start one run', async () => {
    const first = signal('Ada');
    const last = signal('Lovelace');
    let runs = 0;
    const name = __ac(() => async () => {
      runs++;
      return `${first()} ${last()}`;
    });
    name.subscribe(() => {}, true);
    await settled();
    expect(runs).toBe(1);

    batch(() => {
      first('Grace');
      last('Hopper');
    });
    first('Rear Admiral Grace');
    await settled();
    expect(runs).toBe(2);
    expect(name()).toBe('Rear Admiral Grace Hopper');
  });

  describe('what reads the computed as its signals change starts no run of its own', () => {
    /** A page and a search, the orders of both, and a computed that is told of each and reads the orders, as a view does */
    const orders = async () => {
      const page = signal(2);
      const search = signal('');
      const asked: string[] = [];
      const list = __ac(() => async () => {
        asked.push(`${page()} ${search()}`);
        return asked.length;
      });
      const view = computed(() => `${page()} ${search()} ${list()} ${list.loading()} ${String(list.error())}`);
      view.subscribe(() => {}, true);
      await settled();
      expect(asked).toEqual(['2 ']);
      return { page, search, asked, list, view };
    };

    test('two signals of a batch: one run, of both', async () => {
      const { page, search, asked, view } = await orders();
      batch(() => {
        search('lee');
        page(1);
      });
      expect(view()).toBe('1 lee 1 true undefined');
      await settled();
      expect(asked).toEqual(['2 ', '1 lee']);
      expect(view()).toBe('1 lee 2 false undefined');
    });

    test('two writes in a row: one run, of both, and none of the first alone', async () => {
      const { page, search, asked } = await orders();
      search('lee');
      page(1);
      await settled();
      expect(asked).toEqual(['2 ', '1 lee']);
    });

    test('a read, or a load(), after the write is one of that run', async () => {
      const { page, asked, list } = await orders();
      page(1);
      expect(list()).toBe(1);
      expect(list.loading()).toBe(true);
      expect(await list.load()).toBe(2);
      expect(asked).toEqual(['2 ', '1 ']);
    });

    test('a computed that nothing follows runs for a read made in the turn of the write', async () => {
      const id = signal(1);
      const asked: number[] = [];
      const user = __ac(() => async () => {
        asked.push(id());
        return id();
      });
      user();
      await settled();
      id(2);
      expect(user()).toBe(1);
      id(3);
      await settled();
      expect(asked).toEqual([1, 3]);
      expect(user()).toBe(3);
    });

    test('a reload() after the write runs it now, once', async () => {
      const { page, asked, list } = await orders();
      page(1);
      list.reload();
      expect(asked).toEqual(['2 ', '1 ']);
      await settled();
      expect(asked).toEqual(['2 ', '1 ']);
    });
  });

  test('a signal the function no longer reads is no longer followed', async () => {
    const which = signal<'a' | 'b'>('a');
    const a = signal(1);
    const b = signal(10);
    let runs = 0;
    const picked = __ac(() => async () => {
      runs++;
      return which() === 'a' ? a() : b();
    });
    picked.subscribe(() => {}, true);
    await settled();
    which('b');
    await settled();
    expect(runs).toBe(2);
    a(2);
    await settled();
    expect(runs).toBe(2);
    b(20);
    await settled();
    expect(picked()).toBe(20);
  });

  test("what reads the computed follows the computed, and not the signals of its function's first stretch", async () => {
    const id = signal(1);
    const user = __ac(() => async () => `user ${id()}`);
    const seen: (string | undefined)[] = [];
    const dispose = effect(() => void seen.push(user()));
    await settled();
    expect(seen).toEqual([undefined, 'user 1']);

    // The effect runs when the value arrives, not when `id` is written
    id(2);
    expect(seen).toEqual([undefined, 'user 1']);
    await settled();
    expect(seen).toEqual([undefined, 'user 1', 'user 2']);
    dispose();
  });

  test('a function the build did not rewrite is followed up to its first await, and no further', async () => {
    const before = signal(1);
    const after = signal(1);
    const outside = signal(1);
    let runs = 0;
    const sum = __ac(() => async () => {
      runs++;
      const first = before();
      await Promise.resolve();
      return first + after();
    });
    sum.subscribe(() => {}, true);
    // A read made while the function waits is nobody's
    outside();
    await settled();
    expect(sum()).toBe(2);

    after(5);
    outside(2);
    await settled();
    expect(runs).toBe(1);
    before(2);
    await settled();
    expect(runs).toBe(2);
    expect(sum()).toBe(7);
  });

  test('while nothing follows it, a change waits for the next read', async () => {
    const id = signal(1);
    let runs = 0;
    const user = __ac(() => async () => {
      runs++;
      return `user ${id()}`;
    });
    const unsubscribe = user.subscribe(() => {}, true);
    await settled();
    expect(runs).toBe(1);

    unsubscribe();
    id(2);
    id(3);
    await settled();
    expect(runs).toBe(1);
    // The value it has is the one it loaded, and it says that another is on its way
    expect(user.loading()).toBe(true);
    expect(runs).toBe(2);
    expect(user()).toBe('user 1');
    await settled();
    expect(user()).toBe('user 3');
    expect(runs).toBe(2);
  });
});

describe('of two runs of an async computed, the newest wins', () => {
  test("the older run's signal is aborted, its code after the await does not run, and its value is dropped", async () => {
    const id = signal('first');
    const requests = new Map<string, ReturnType<typeof deferred<string>>>();
    const signals = new Map<string, AbortSignal>();
    const afterAwait: string[] = [];
    const user = __ac((run) => async (signal) => {
      try {
        const asked = id();
        signals.set(asked, signal);
        requests.set(asked, deferred<string>());
        const found = run.a(await run.p(requests.get(asked)!.promise));
        afterAwait.push(asked);
        return found;
      } finally {
        run.p();
      }
    });
    const seen: (string | undefined)[] = [];
    user.subscribe((value) => seen.push(value));

    id('second');
    await settled();
    expect(signals.get('first')!.aborted).toBe(true);
    expect(signals.get('second')!.aborted).toBe(false);

    // The second request answers first, and the first one last
    requests.get('second')!.resolve('the second answer');
    await settled();
    requests.get('first')!.resolve('the first answer');
    await settled();

    expect(user()).toBe('the second answer');
    expect(seen).toEqual([undefined, 'the second answer']);
    expect(afterAwait).toEqual(['second']);
    expect(user.loading()).toBe(false);
  });

  test('the run that was overtaken stops with an AbortError, which a catch of the function does not handle', async () => {
    const id = signal(1);
    const requests: ReturnType<typeof deferred<number>>[] = [];
    const caught: unknown[] = [];
    const thrown: unknown[] = [];
    const user = __ac((run) => async () => {
      try {
        const request = deferred<number>();
        requests.push(request);
        const asked = id();
        try {
          return run.a(await run.p(request.promise));
        } catch (error) {
          // Where the compiler starts every catch of the function
          run.a();
          caught.push(error);
          return -asked;
        }
      } catch (error) {
        thrown.push(error);
        throw error;
      } finally {
        run.p();
      }
    });
    user.subscribe(() => {}, true);
    id(2);
    await settled();
    requests[0]!.resolve(1);
    requests[1]!.reject(new Error('not found'));
    await settled();

    // The newest run's own failure is its catch's; the older run's abort is not
    expect(caught.map(String)).toEqual(['Error: not found']);
    expect(user()).toBe(-2);
    expect(thrown).toHaveLength(1);
    expect((thrown[0] as Error).name).toBe('AbortError');
  });

  test('a signal read in a catch, after an await that failed, is followed', async () => {
    const fallback = signal('nobody');
    const user = __ac((run) => async () => {
      try {
        try {
          return run.a(await run.p(Promise.reject<string>(new Error('down'))));
        } catch {
          run.a();
          return fallback();
        }
      } finally {
        run.p();
      }
    });
    user.subscribe(() => {}, true);
    await settled();
    expect(user()).toBe('nobody');
    fallback('a guest');
    await settled();
    expect(user()).toBe('a guest');
  });
});

describe('an async computed that fails', () => {
  test('error() holds what the run threw, the value stays, and the next run clears the error', async () => {
    const id = signal(1);
    const user = __ac(() => async () => {
      if (id() === 2) throw new Error('no user 2');
      return `user ${id()}`;
    });
    const errors: unknown[] = [];
    user.error.subscribe((error) => errors.push(error), true);
    expect(user.error()).toBeUndefined();
    await settled();
    expect(user()).toBe('user 1');

    id(2);
    await settled();
    expect(String(user.error())).toBe('Error: no user 2');
    expect(user()).toBe('user 1');
    expect(user.loading()).toBe(false);

    id(3);
    expect(user.error()).toBeUndefined();
    expect(user.loading()).toBe(true);
    await settled();
    expect(user()).toBe('user 3');
    expect(errors.map(String)).toEqual(['Error: no user 2', 'undefined']);
  });

  test('a new run says loading() before it clears the error, and an ended one gives its result before loading() is false', async () => {
    let id = 1;
    const user = __ac(() => async () => {
      if (id === 1) throw new Error('no user 1');
      return `user ${id}`;
    });
    const states: string[] = [];
    const state = () => `${user.loading() ? 'loading' : 'idle'} ${user.error() ? 'failed' : 'ok'} ${user()}`;
    user.subscribe(() => states.push(state()), true);
    user.loading.subscribe(() => states.push(state()), true);
    user.error.subscribe(() => states.push(state()), true);
    await settled();
    id = 2;
    user.reload();
    await settled();
    expect(states).toEqual([
      'loading failed undefined',
      'idle failed undefined',
      'loading failed undefined',
      'loading ok undefined',
      'loading ok user 2',
      'idle ok user 2',
    ]);
  });

  test('a run that is rejected with nothing has an error all the same', async () => {
    const user = __ac(() => () => Promise.reject<string>());
    user.error.subscribe(() => {}, true);
    await settled();
    expect(String(user.error())).toBe('Error: [thane] An async computed failed without an error');
  });

  test('error() is an Error: what else was thrown is its message, and its cause, and load() rejects with it', async () => {
    const user = __ac(() => () => Promise.reject<string>('offline'));
    user.error.subscribe(() => {}, true);
    const waited = user.load().catch((thrown: unknown) => thrown);
    await settled();
    expect(user.error()).toBeInstanceOf(Error);
    expect(user.error()?.message).toBe('offline');
    expect(user.error()?.cause).toBe('offline');
    expect(await waited).toBe(user.error());
  });

  test('a failure whose value is followed and whose error is not is reported as an error nothing caught', async () => {
    const unseen = await reported(async () => {
      const user = __ac(() => async (): Promise<string> => {
        throw new Error('nobody watches');
      });
      user.subscribe(() => {}, true);
      user();
      await settled();
    });
    expect(unseen.map(String)).toEqual(['Error: nobody watches']);

    // An effect that reads the value follows it
    const read = await reported(async () => {
      const user = __ac(() => async (): Promise<string> => {
        throw new Error('read by an effect');
      });
      const stop = effect(() => void user());
      await settled();
      stop();
    });
    expect(read.map(String)).toEqual(['Error: read by an effect']);

    const followed = await reported(async () => {
      const user = __ac(() => async (): Promise<string> => {
        throw new Error('shown');
      });
      user.error.subscribe(() => {}, true);
      await settled();
    });
    expect(followed).toEqual([]);

    const awaited = await reported(async () => {
      const user = __ac(() => async (): Promise<string> => {
        throw new Error('awaited');
      });
      await user.load().catch(() => {});
      await settled();
    });
    expect(awaited).toEqual([]);
  });

  test('the failure of a computed that nothing follows at all is kept, not reported', async () => {
    // A page that was left while it loaded, an entry of a cache that is not on screen: nothing shows its value
    // without its failure, and what follows it next reads the failure
    let user!: ReturnType<typeof __ac<string>>;
    const left = await reported(async () => {
      user = __ac(() => async (): Promise<string> => {
        throw new Error('left');
      });
      const leave = user.subscribe(() => {}, true);
      user();
      leave();
      await settled();
    });
    expect(left).toEqual([]);
    expect(user.error()?.message).toBe('left');
    expect(user.loading()).toBe(false);
  });

  test('a failure first followed by what the end of loading puts on the page is not reported', async () => {
    // What `when(user.loading(), A, B)` does when B shows `user.error()`: nothing reads the error until loading ends
    const branch = await reported(async () => {
      const user = __ac(() => async (): Promise<string> => {
        throw new Error('shown when loading ends');
      });
      user.loading.subscribe((loading) => {
        if (!loading) user.error.subscribe(() => {}, true);
      }, true);
      await settled();
    });
    expect(branch).toEqual([]);

    // A computed that reads the error only once loading has ended follows it from then on
    const derived = await reported(async () => {
      const user = __ac(() => async (): Promise<string> => {
        throw new Error('read when loading ends');
      });
      const failed = computed(() => !user.loading() && user.error() !== undefined);
      failed.subscribe(() => {}, true);
      await settled();
      expect(failed()).toBe(true);
    });
    expect(derived).toEqual([]);

    // Loading ends and still nothing reads the error: reported
    const unread = await reported(async () => {
      const user = __ac(() => async (): Promise<string> => {
        throw new Error('never read');
      });
      user.loading.subscribe(() => {}, true);
      await settled();
    });
    expect(unread.map(String)).toEqual(['Error: never read']);
  });
});

describe('whether a value has loaded comes from the run, not from the value', () => {
  /** What the compiled `when(user, ready, { loading, failed })` reads: the three conditions, as it writes them */
  const shown = (user: ReturnType<typeof __ac<unknown>>): string => {
    const loaded = (user as unknown as Record<string, number | undefined>)[ASYNC_LOADED];
    if (user.error() !== undefined && !(loaded! > ASYNC_KEPT)) return 'failed';
    return !user.loading() || loaded ? 'ready' : 'loading';
  };

  test('it is set before the first value is written, and a loaded null, 0 or empty string is a value', async () => {
    for (const value of [null, 0, '', false, undefined]) {
      const request = deferred<unknown>();
      const user = __ac(() => () => request.promise);
      // What a subscriber of the value sees as the value arrives
      const seen: string[] = [];
      user.subscribe(() => seen.push(shown(user)), true);
      expect(shown(user)).toBe('loading');
      request.resolve(value);
      await settled();
      expect(shown(user)).toBe('ready');
      if (value !== undefined) expect(seen).toEqual(['ready']);
    }
  });

  test('ready stays through a reload, and through one that fails: the value is kept, and error() says it failed', async () => {
    let request = deferred<string>();
    const user = __ac(() => () => request.promise);
    const states: string[] = [];
    const note = (): void => void (states.at(-1) !== shown(user) && states.push(shown(user)));
    user.loading.subscribe(note);
    user.error.subscribe(note, true);
    request.resolve('Ada');
    await settled();

    request = deferred();
    user.reload();
    expect(shown(user)).toBe('ready');
    request.reject(new Error('down'));
    await settled();
    expect(shown(user)).toBe('ready');
    expect(user()).toBe('Ada');
    expect(user.error()?.message).toBe('down');

    request = deferred();
    user.reload();
    expect(shown(user)).toBe('ready');
    expect(user.error()).toBeUndefined();
    request.resolve('Grace');
    await settled();
    expect(states).toEqual(['loading', 'ready']);
    expect(user()).toBe('Grace');
  });

  test('a run that a changed signal asked for, and that fails, is failed: the value it kept answers something else', async () => {
    const id = signal(1);
    let request = deferred<string>();
    const user = __ac(() => () => {
      id();
      return request.promise;
    });
    const states: string[] = [];
    const note = (): void => void (states.at(-1) !== shown(user) && states.push(shown(user)));
    user.loading.subscribe(note);
    user.error.subscribe(note, true);
    request.resolve('Ada');
    await settled();

    request = deferred();
    id(2);
    await settled();
    expect(shown(user)).toBe('ready');
    request.reject(new Error('down'));
    await settled();
    expect(shown(user)).toBe('failed');

    // Asked again, the same thing fails again: still nothing that answers it
    request = deferred();
    user.reload();
    request.reject(new Error('down again'));
    await settled();
    expect(shown(user)).toBe('failed');

    request = deferred();
    user.reload();
    request.resolve('Grace');
    await settled();
    expect(states).toEqual(['loading', 'ready', 'failed', 'ready', 'failed', 'ready']);

    // And what loaded for it is kept from then on
    request = deferred();
    user.reload();
    request.reject(new Error('down'));
    await settled();
    expect(shown(user)).toBe('ready');
  });

  test('a signal that changes after a re-read failed shows no failure on the way to the next run', async () => {
    const id = signal(1);
    let request = deferred<string>();
    const user = __ac(() => () => {
      id();
      return request.promise;
    });
    const states: string[] = [];
    const note = (): void => void states.push(shown(user));
    user.loading.subscribe(note);
    user.error.subscribe(note, true);
    request.resolve('Ada');
    await settled();
    request = deferred();
    user.reload();
    request.reject(new Error('down'));
    await settled();
    expect(shown(user)).toBe('ready');

    states.length = 0;
    request = deferred();
    id(2);
    await settled();
    expect(states.length).toBeGreaterThan(0);
    expect(new Set(states)).toEqual(new Set(['ready']));
    request.reject(new Error('down'));
    await settled();
    expect(shown(user)).toBe('failed');
  });

  test('a first run that fails has loaded nothing: a reload after it is loading', async () => {
    let request = deferred<string>();
    const user = __ac(() => () => request.promise);
    const states: string[] = [];
    const note = (): void => void (states.at(-1) !== shown(user) && states.push(shown(user)));
    user.loading.subscribe(note);
    user.error.subscribe(note, true);
    request.reject(new Error('down'));
    await settled();
    expect(shown(user)).toBe('failed');

    request = deferred();
    user.reload();
    expect(shown(user)).toBe('loading');
    request.resolve('Ada');
    await settled();
    expect(states).toEqual(['loading', 'failed', 'loading', 'ready']);
  });
});

describe('reload() and load()', () => {
  test('reload() runs it again now, with loading() true and the value kept', async () => {
    let version = 0;
    const list = __ac(() => async () => `version ${++version}`);
    list.subscribe(() => {}, true);
    await settled();
    expect(list()).toBe('version 1');

    list.reload();
    expect(version).toBe(2);
    expect(list.loading()).toBe(true);
    expect(list()).toBe('version 1');
    await settled();
    expect(list()).toBe('version 2');
    expect(list.loading()).toBe(false);
  });

  test('a subscriber that reads the computed as a reload is announced starts no run of its own', async () => {
    let runs = 0;
    const list = __ac(() => async () => ++runs);
    const seen: string[] = [];
    list.loading.subscribe(() => seen.push(`${list.loading()} ${list()} ${String(list.error())}`), true);
    await settled();
    expect(seen).toEqual(['false 1 undefined']);

    list.reload();
    expect(runs).toBe(2);
    await settled();
    expect(runs).toBe(2);
    expect(seen).toEqual(['false 1 undefined', 'true 1 undefined', 'false 2 undefined']);
  });

  test('a reload() from a subscriber, as a reload is announced, leaves one run that ends', async () => {
    let runs = 0;
    const requests: ReturnType<typeof deferred<number>>[] = [];
    const list = __ac((run) => async () => {
      try {
        runs++;
        requests.push(deferred<number>());
        return run.a(await run.p(requests[requests.length - 1]!.promise));
      } finally {
        run.p();
      }
    });
    list();
    requests[0]!.resolve(1);
    await settled();
    let again = true;
    list.loading.subscribe((loading) => {
      if (loading && again) {
        again = false;
        list.reload();
      }
    }, true);
    list.reload();
    const started = runs;
    requests.forEach((request, index) => request.resolve(index + 1));
    await settled();
    expect(list()).toBe(started);
    expect(list.loading()).toBe(false);
  });

  test('reload() while a run is in flight overtakes it', async () => {
    const requests: ReturnType<typeof deferred<string>>[] = [];
    const signals: AbortSignal[] = [];
    const list = __ac((run) => async (signal) => {
      try {
        signals.push(signal);
        requests.push(deferred<string>());
        return run.a(await run.p(requests[requests.length - 1]!.promise));
      } finally {
        run.p();
      }
    });
    list();
    list.reload();
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    requests[0]!.resolve('old');
    requests[1]!.resolve('new');
    await settled();
    expect(list()).toBe('new');
  });

  test('load() waits for the run in flight, gives the value of one that has ended, and rejects with what a run threw', async () => {
    const request = deferred<string>();
    const user = __ac((run) => async () => {
      try {
        return run.a(await run.p(request.promise));
      } finally {
        run.p();
      }
    });
    let loaded: string | undefined;
    void user.load().then((value) => (loaded = value));
    await settled();
    expect(loaded).toBeUndefined();
    request.resolve('Ada');
    await settled();
    expect(loaded).toBe('Ada');
    expect(await user.load()).toBe('Ada');

    const failing = __ac(() => async (): Promise<string> => {
      throw new Error('down');
    });
    await expect(failing.load()).rejects.toThrow('down');
    await expect(failing.load()).rejects.toThrow('down');
  });

  test('a load() whose run is overtaken waits for the newest run', async () => {
    const id = signal(1);
    const requests: ReturnType<typeof deferred<string>>[] = [];
    const user = __ac((run) => async () => {
      try {
        const asked = id();
        requests.push(deferred<string>());
        return `${asked}: ${run.a(await run.p(requests[requests.length - 1]!.promise))}`;
      } finally {
        run.p();
      }
    });
    const loaded = user.load();
    id(2);
    await settled();
    expect(requests).toHaveLength(2);
    requests[0]!.resolve('old');
    requests[1]!.resolve('new');
    expect(await loaded).toBe('2: new');
  });

  test('an async computed that awaits another waits for it, and runs again when the other does', async () => {
    const id = signal(1);
    const userRequests: ReturnType<typeof deferred<{ teamId: number }>>[] = [];
    const user = __ac((run) => async () => {
      try {
        id();
        userRequests.push(deferred<{ teamId: number }>());
        return run.a(await run.p(userRequests[userRequests.length - 1]!.promise));
      } finally {
        run.p();
      }
    });
    const teamCalls: number[] = [];
    const team = __ac((run) => async () => {
      try {
        const teamId = run.a(await run.p(user.load())).teamId;
        teamCalls.push(teamId);
        return `team ${teamId}`;
      } finally {
        run.p();
      }
    });
    team.subscribe(() => {}, true);
    await settled();
    // The team's read started the user, and waits for it
    expect(userRequests).toHaveLength(1);
    expect(team()).toBeUndefined();
    expect(team.loading()).toBe(true);

    userRequests[0]!.resolve({ teamId: 7 });
    await settled();
    expect(team()).toBe('team 7');
    expect(team.loading()).toBe(false);

    // The user loads again: the team is loading from then on, and has its value when the user's is in
    id(2);
    await settled();
    expect(team.loading()).toBe(true);
    expect(team()).toBe('team 7');
    userRequests[1]!.resolve({ teamId: 8 });
    await settled();
    expect(team()).toBe('team 8');
    expect(teamCalls).toEqual([7, 8]);
  });

  test('an async computed that awaits another fails when the other fails, and loads when it is loaded again', async () => {
    let down = true;
    const user = __ac(() => async () => {
      if (down) throw new Error('user is down');
      return { teamId: 7 };
    });
    const team = __ac((run) => async () => {
      try {
        return `team ${run.a(await run.p(user.load())).teamId}`;
      } finally {
        run.p();
      }
    });
    team.error.subscribe(() => {}, true);
    await settled();
    expect(String(team.error())).toBe('Error: user is down');
    expect(team()).toBeUndefined();

    down = false;
    user.reload();
    await settled();
    expect(team.error()).toBeUndefined();
    expect(team()).toBe('team 7');
  });
});

describe('an async computed is owned like a computed', () => {
  test('one created while an owner runs is disposed with it, which aborts the run in flight', async () => {
    const owner: Owner = [];
    const id = signal(1);
    const signals: AbortSignal[] = [];
    const afterAwait: number[] = [];
    const request = deferred<string>();
    const user = __owning(owner, () =>
      __ac((run) => async (signal) => {
        try {
          signals.push(signal);
          const asked = id();
          const found = run.a(await run.p(request.promise));
          afterAwait.push(asked);
          return found;
        } finally {
          run.p();
        }
      }),
    );
    expect(owner).toHaveLength(1);
    user();
    expect(signals[0]!.aborted).toBe(false);

    // What destroying a component does with its cleanups
    for (const cleanup of owner) cleanup();
    expect(signals[0]!.aborted).toBe(true);
    request.resolve('Ada');
    await settled();
    expect(afterAwait).toEqual([]);
    expect(user()).toBeUndefined();

    // Nothing starts another run
    id(2);
    user.reload();
    await settled();
    expect(signals).toHaveLength(1);
  });

  test('a load() of a disposed one rejects with the abort', async () => {
    const pending = __ac(() => () => new Promise<string>(() => {}));
    const waiting = pending.load();
    pending.dispose();
    await expect(waiting).rejects.toHaveProperty('name', 'AbortError');
    await expect(pending.load()).rejects.toHaveProperty('name', 'AbortError');

    let runs = 0;
    const unread = __ac(() => async () => ++runs);
    unread.dispose();
    await expect(unread.load()).rejects.toHaveProperty('name', 'AbortError');
    expect(unread()).toBeUndefined();
    expect(runs).toBe(0);

    // One that has its value keeps it
    const loaded = __ac(() => async () => 'Ada');
    await loaded.load();
    loaded.dispose();
    expect(loaded()).toBe('Ada');
    expect(await loaded.load()).toBe('Ada');
  });

  test('what the function creates is not owned by what read the computed first', async () => {
    const owner: Owner = [];
    const user = __ac(() => async () => {
      const inner = computed(() => 1);
      return inner();
    });
    __owning(owner, () => user());
    await settled();
    expect(owner).toHaveLength(0);
  });
});

describe('a computed whose function returns a promise the build did not compile', () => {
  test('a development build says so, by the function', async () => {
    const load = (): Promise<number> => Promise.resolve(1);
    const value = computed(load as () => unknown);
    expect(() => value()).toThrow(
      '[thane] A promise is what the computed `() => Promise.resolve(1)` returned, and the build did not compile ' +
        'it into an async computed. Write the function in the call, `computed(async (signal) => …)`, or give it a ' +
        'type the build can read.',
    );
  });

  test('a rejected promise of such a computed is not reported a second time', async () => {
    const unseen = await reported(async () => {
      const value = computed((() => Promise.reject(new Error('down'))) as () => unknown);
      expect(() => value()).toThrow('A promise is what the computed');
      await settled();
    });
    expect(unseen).toEqual([]);
  });
});
