/**
 * Actions and the optimistic values they show, as the build compiles them: `user.optimistic(next)` in the function
 * of an action is `_o(user, next)`, with `const _o = __opt();` where the function starts
 * (src/compiler/plugins/async-computed/optimistic.ts is what writes it so), and the async computed is a call of
 * `__ac`. These tests write those forms by hand. The browser tests are e2e/tests/findings.spec.ts.
 */
import { describe, expect, test } from 'bun:test';
import { ASYNC_LOADED } from '../contracts/index.js';
import { __opt, action } from './action.js';
import { __ac } from './async-computed.js';
import { effect, signal } from './signal.js';
import type { AsyncComputed } from './types.js';

/** Every promise that is settled has run what waits for it */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A promise a test settles by hand */
const deferred = <T = void>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/** An async computed whose every run waits for the test: `requests` has one for each run that started */
const loaded = <T>() => {
  const requests: ReturnType<typeof deferred<T>>[] = [];
  const computed = __ac<T>((run) => async () => {
    const request = deferred<T>();
    requests.push(request);
    try {
      return run.a(await run.p(request.promise));
    } finally {
      run.p();
    }
  });
  /** Every value the computed has shown, from the first */
  const shown: (T | undefined)[] = [];
  computed.subscribe((value) => shown.push(value));
  return { computed, requests, shown };
};

/** The flag `when()` reads: whether a value has loaded */
const hasLoaded = (computed: AsyncComputed<unknown>): boolean =>
  !!(computed as unknown as Record<string, unknown>)[ASYNC_LOADED];

describe('an action runs its function, and says how the call went', () => {
  test('a call is given its arguments, is pending until it ends, and its promise is true', async () => {
    const saved = deferred();
    const given: unknown[] = [];
    const save = action(async (title: string, done: boolean) => {
      given.push(title, done);
      await saved.promise;
    });
    expect(save.pending()).toBe(false);
    expect(save.error()).toBeUndefined();

    const call = save('Write', true);
    expect(given).toEqual(['Write', true]);
    expect(save.pending()).toBe(true);

    saved.resolve();
    expect(await call).toBe(true);
    expect(save.pending()).toBe(false);
    expect(save.error()).toBeUndefined();
  });

  test('a function that throws gives false, and error() is what it threw', async () => {
    const boom = new Error('boom');
    const saved = deferred();
    const save = action(async () => {
      await saved.promise;
    });
    const seen: [boolean, unknown][] = [];
    effect(() => void seen.push([save.pending(), save.error()]));

    const call = save();
    saved.reject(boom);
    expect(await call).toBe(false);
    expect(save.error()).toBe(boom);
    expect(save.pending()).toBe(false);
    // The error is there before the call stops being pending: nothing sees a call that has ended without one
    expect(seen).toEqual([
      [false, undefined],
      [true, undefined],
      [true, boom],
      [false, boom],
    ]);
  });

  test('a new call clears the error, after it is pending', async () => {
    let fail = true;
    const save = action(async () => {
      if (fail) throw new Error('first');
    });
    await save();
    expect(save.error()).toBeInstanceOf(Error);

    const seen: [boolean, boolean][] = [];
    effect(() => void seen.push([save.pending(), save.error() !== undefined]));
    fail = false;
    expect(await save()).toBe(true);
    expect(seen).toEqual([
      [false, true],
      [true, true],
      [true, false],
      [false, false],
    ]);
  });

  test('it is pending until every call in flight has ended', async () => {
    const first = deferred();
    const second = deferred();
    const waits = [first, second];
    const save = action(async () => {
      await waits.shift()!.promise;
    });
    const a = save();
    const b = save();
    first.resolve();
    await a;
    expect(save.pending()).toBe(true);
    second.resolve();
    await b;
    expect(save.pending()).toBe(false);
  });

  test('a function that throws before it returns a promise has failed too', async () => {
    const save = action((() => {
      throw new Error('at once');
    }) as () => Promise<void>);
    expect(await save()).toBe(false);
    expect((save.error() as Error).message).toBe('at once');
    expect(save.pending()).toBe(false);
  });

  test('a call that throws nothing at all has an error still', async () => {
    const save = action(async () => {
      throw undefined;
    });
    expect(await save()).toBe(false);
    expect(save.error()?.message).toBe('[thane] An action failed without an error');
  });

  test('error() is an Error: what else was thrown is its message, and its cause', async () => {
    const save = action(async (thrown: unknown) => {
      throw thrown;
    });
    await save('declined');
    expect(save.error()).toBeInstanceOf(Error);
    expect(save.error()?.message).toBe('declined');
    expect(save.error()?.cause).toBe('declined');
    const status = { code: 409 };
    await save(status);
    expect(save.error()?.cause).toBe(status);
    const own = new TypeError('mine');
    await save(own);
    expect(save.error()).toBe(own);
  });

  test('what the function reads is not followed by the effect that called it', async () => {
    const title = signal('one');
    const trigger = signal(0);
    let calls = 0;
    const save = action(async () => {
      calls++;
      title();
    });
    effect(() => {
      trigger();
      void save();
    });
    expect(calls).toBe(1);
    title('two');
    expect(calls).toBe(1);
    trigger(1);
    expect(calls).toBe(2);
    await settled();
  });

  test('a signal the function writes is written when it is written, and stays written when the call throws', async () => {
    const count = signal(0);
    const save = action(async () => {
      count(count() + 1);
      await Promise.resolve();
      count(count() + 1);
      throw new Error('late');
    });
    const call = save();
    expect(count()).toBe(1);
    expect(await call).toBe(false);
    expect(count()).toBe(2);
  });

  test('a function that awaits each value of a source is pending to its end, and writes as each one arrives', async () => {
    const reply = signal('');
    const words = [deferred<string>(), deferred<string>()];
    const ask = action(async () => {
      reply('');
      for await (const word of words.map((word) => word.promise)) reply(reply() + word);
    });
    const call = ask();
    words[0]!.resolve('Hello');
    await settled();
    expect(reply()).toBe('Hello');
    expect(ask.pending()).toBe(true);
    words[1]!.resolve(' there');
    expect(await call).toBe(true);
    expect(reply()).toBe('Hello there');
    expect(ask.pending()).toBe(false);
  });
});

describe('an optimistic value is shown over what the computed loaded', () => {
  test('at once, and the reloaded value takes its place when the action has returned: nothing else is shown between', async () => {
    const { computed: name, requests, shown } = loaded<string>();
    requests[0]!.resolve('Ada');
    await settled();
    expect(shown).toEqual([undefined, 'Ada']);

    const saved = deferred();
    const rename = action(async (next: string) => {
      const _o = __opt();
      _o(name, next);
      await saved.promise;
    });
    const call = rename('Grace');
    expect(name()).toBe('Grace');
    expect(requests).toHaveLength(1);

    saved.resolve();
    expect(await call).toBe(true);
    // The action returned: the computed reloads, and shows the optimistic value while it does
    expect(requests).toHaveLength(2);
    expect(name.loading()).toBe(true);
    expect(name()).toBe('Grace');

    requests[1]!.resolve('Grace Hopper');
    await settled();
    expect(name()).toBe('Grace Hopper');
    expect(shown).toEqual([undefined, 'Ada', 'Grace', 'Grace Hopper']);
  });

  test('and is taken away when the action throws: the loaded value is shown again, and nothing reloads', async () => {
    const { computed: name, requests, shown } = loaded<string>();
    requests[0]!.resolve('Ada');
    await settled();

    const saved = deferred();
    const rename = action(async (next: string) => {
      const _o = __opt();
      _o(name, next);
      await saved.promise;
    });
    const call = rename('Grace');
    expect(name()).toBe('Grace');
    saved.reject(new Error('refused'));
    expect(await call).toBe(false);
    expect(name()).toBe('Ada');
    expect(requests).toHaveLength(1);
    expect(shown).toEqual([undefined, 'Ada', 'Grace', 'Ada']);
    expect((rename.error() as Error).message).toBe('refused');
  });

  test('a function is given the current value, and each value is applied over the ones before it', async () => {
    const { computed: list, requests } = loaded<string[]>();
    requests[0]!.resolve(['a']);
    await settled();

    const saved = deferred();
    const add = action(async () => {
      const _o = __opt();
      _o(list, (items) => [...items, 'b']);
      await Promise.resolve();
      _o(list, (items) => [...items, 'c']);
      await saved.promise;
    });
    const call = add();
    expect(list()).toEqual(['a', 'b']);
    await settled();
    expect(list()).toEqual(['a', 'b', 'c']);

    saved.resolve();
    await call;
    // One reload for the call, however many values it gave
    expect(requests).toHaveLength(2);
    requests[1]!.resolve(['a', 'b', 'c', 'd']);
    await settled();
    expect(list()).toEqual(['a', 'b', 'c', 'd']);
  });

  test('two actions in flight both show, and when one has reloaded the other is applied over the new value', async () => {
    const { computed: list, requests, shown } = loaded<string[]>();
    requests[0]!.resolve(['a']);
    await settled();

    const waits = { b: deferred(), c: deferred() };
    const add = action(async (item: 'b' | 'c') => {
      const _o = __opt();
      _o(list, (items) => [...items, item]);
      await waits[item].promise;
    });
    const first = add('b');
    const second = add('c');
    expect(list()).toEqual(['a', 'b', 'c']);

    waits.b.resolve();
    await first;
    expect(list()).toEqual(['a', 'b', 'c']);
    requests[1]!.resolve(['a', 'B']);
    await settled();
    // The first one's value is in what loaded; the second one's is still its own
    expect(list()).toEqual(['a', 'B', 'c']);
    expect(add.pending()).toBe(true);

    waits.c.resolve();
    await second;
    expect(list()).toEqual(['a', 'B', 'c']);
    requests[2]!.resolve(['a', 'B', 'C']);
    await settled();
    expect(list()).toEqual(['a', 'B', 'C']);
    expect(shown.slice(2)).toEqual([
      ['a', 'b'],
      ['a', 'b', 'c'],
      ['a', 'B', 'c'],
      ['a', 'B', 'C'],
    ]);
  });

  test('of two actions in flight, the one that throws takes only its own value away', async () => {
    const { computed: list, requests } = loaded<string[]>();
    requests[0]!.resolve(['a']);
    await settled();

    const waits = { b: deferred(), c: deferred() };
    const add = action(async (item: 'b' | 'c') => {
      const _o = __opt();
      _o(list, (items) => [...items, item]);
      await waits[item].promise;
    });
    const first = add('b');
    const second = add('c');
    waits.b.reject(new Error('no b'));
    expect(await first).toBe(false);
    expect(list()).toEqual(['a', 'c']);
    expect(requests).toHaveLength(1);

    waits.c.resolve();
    expect(await second).toBe(true);
    requests[1]!.resolve(['a', 'C']);
    await settled();
    expect(list()).toEqual(['a', 'C']);
  });

  test('one made before the first value has loaded is applied when that is in', async () => {
    const { computed: list, requests, shown } = loaded<string[]>();
    const saved = deferred();
    const add = action(async () => {
      const _o = __opt();
      _o(list, (items) => [...items, 'new']);
      await saved.promise;
    });
    const call = add();
    // Nothing has loaded: there is nothing to show it over, and `when()` still shows `loading`
    expect(list()).toBeUndefined();
    expect(hasLoaded(list)).toBe(false);

    requests[0]!.resolve(['a']);
    await settled();
    expect(list()).toEqual(['a', 'new']);
    expect(hasLoaded(list)).toBe(true);

    saved.resolve();
    await call;
    requests[1]!.resolve(['a', 'saved']);
    await settled();
    expect(list()).toEqual(['a', 'saved']);
    expect(shown).toEqual([undefined, ['a', 'new'], ['a', 'saved']]);
  });

  test('a value the computed loads while the action is in flight is shown with the optimistic one over it', async () => {
    const { computed: list, requests } = loaded<string[]>();
    requests[0]!.resolve(['a']);
    await settled();

    const saved = deferred();
    const add = action(async () => {
      const _o = __opt();
      _o(list, (items) => [...items, 'mine']);
      await saved.promise;
    });
    const call = add();
    list.reload();
    requests[1]!.resolve(['a', 'theirs']);
    await settled();
    expect(list()).toEqual(['a', 'theirs', 'mine']);

    saved.resolve();
    await call;
    requests[2]!.resolve(['a', 'theirs', 'mine!']);
    await settled();
    expect(list()).toEqual(['a', 'theirs', 'mine!']);
  });

  test('a reload that fails after the action returned leaves the value shown, until a value has loaded', async () => {
    const { computed: name, requests } = loaded<string>();
    requests[0]!.resolve('Ada');
    await settled();
    // Follows the failure, as a `failed` branch does: nothing is reported as uncaught
    name.error.subscribe(() => {});

    const rename = action(async (next: string) => {
      const _o = __opt();
      _o(name, next);
    });
    expect(await rename('Grace')).toBe(true);
    requests[1]!.reject(new Error('offline'));
    await settled();
    expect((name.error() as Error).message).toBe('offline');
    expect(name()).toBe('Grace');

    name.reload();
    requests[2]!.resolve('Grace Hopper');
    await settled();
    expect(name.error()).toBeUndefined();
    expect(name()).toBe('Grace Hopper');
  });

  test('an action that another one starts has its own values: each call takes away what it gave', async () => {
    const { computed: list, requests } = loaded<string[]>();
    requests[0]!.resolve(['a']);
    await settled();

    const inner = action(async () => {
      const _o = __opt();
      _o(list, (items) => [...items, 'inner']);
      await Promise.resolve();
      throw new Error('inner failed');
    });
    const saved = deferred();
    const outer = action(async () => {
      const _o = __opt();
      const started = inner();
      _o(list, (items) => [...items, 'outer']);
      await started;
      await saved.promise;
    });
    const call = outer();
    expect(list()).toEqual(['a', 'inner', 'outer']);
    await settled();
    expect(list()).toEqual(['a', 'outer']);
    saved.resolve();
    expect(await call).toBe(true);
    requests[1]!.resolve(['a', 'OUTER']);
    await settled();
    expect(list()).toEqual(['a', 'OUTER']);
  });

  test('one given after its action has ended is not shown, and a development build says so', async () => {
    const { computed: name, requests } = loaded<string>();
    requests[0]!.resolve('Ada');
    await settled();

    let late!: () => void;
    const rename = action(async () => {
      const _o = __opt();
      late = () => _o(name, 'too late');
    });
    await rename();
    expect(late).toThrow(
      '[thane] `optimistic()` ran after its action had ended, so its value is not shown. ' +
        'Call it before the action returns: `await` what the action starts.',
    );
    expect(name()).toBe('Ada');
  });

  test('a computed that no action has given a value writes what it loads as before', async () => {
    const { computed: name, requests, shown } = loaded<string>();
    requests[0]!.resolve('Ada');
    await settled();
    name.reload();
    requests[1]!.resolve('Grace');
    await settled();
    expect(shown).toEqual([undefined, 'Ada', 'Grace']);
  });
});

describe('an optimistic value given with a key takes the place of the one shown for that key', () => {
  type Line = { id: number; quantity: number };

  /** A cart of two lines that has loaded, and an action that changes one line and waits for the test */
  const cart = async () => {
    const { computed: lines, requests } = loaded<Line[]>();
    requests[0]!.resolve([
      { id: 1, quantity: 1 },
      { id: 2, quantity: 5 },
    ]);
    await settled();
    const saves: ReturnType<typeof deferred<void>>[] = [];
    const change = action(async (id: number, quantity: number) => {
      const _o = __opt();
      const save = deferred();
      saves.push(save);
      _o(lines, (shown) => shown.map((line) => (line.id === id ? { ...line, quantity } : line)), { key: id });
      await save.promise;
    });
    const quantities = () => lines()!.map((line) => line.quantity);
    return { lines, requests, saves, change, quantities };
  };

  test('of two saves of one line the later choice shows, also once its own save has ended and the earlier one has not', async () => {
    const { requests, saves, change, quantities } = await cart();
    const first = change(1, 2);
    const second = change(1, 3);
    expect(quantities()).toEqual([3, 5]);

    // The later save ends first, and the cart read after it arrives while the earlier save is in flight
    saves[1]!.resolve();
    await second;
    expect(quantities()).toEqual([3, 5]);
    requests[1]!.resolve([
      { id: 1, quantity: 3 },
      { id: 2, quantity: 5 },
    ]);
    await settled();
    // Without the key the earlier value, still its call's, would show here: 2
    expect(quantities()).toEqual([3, 5]);
    expect(change.pending()).toBe(true);

    saves[0]!.resolve();
    await first;
    requests[2]!.resolve([
      { id: 1, quantity: 3 },
      { id: 2, quantity: 5 },
    ]);
    await settled();
    expect(quantities()).toEqual([3, 5]);
    expect(change.pending()).toBe(false);
  });

  test('the earlier save ends first: the later choice stays over what the cart loads', async () => {
    const { requests, saves, change, quantities } = await cart();
    const first = change(1, 2);
    const second = change(1, 3);

    saves[0]!.resolve();
    await first;
    requests[1]!.resolve([
      { id: 1, quantity: 2 },
      { id: 2, quantity: 5 },
    ]);
    await settled();
    expect(quantities()).toEqual([3, 5]);

    saves[1]!.resolve();
    await second;
    requests[2]!.resolve([
      { id: 1, quantity: 3 },
      { id: 2, quantity: 5 },
    ]);
    await settled();
    expect(quantities()).toEqual([3, 5]);
  });

  test('a later save that throws takes its value away, and the earlier choice, still being saved, shows again', async () => {
    const { requests, saves, change, quantities } = await cart();
    const first = change(1, 2);
    const second = change(1, 3);

    saves[1]!.reject(new Error('declined'));
    expect(await second).toBe(false);
    // What the save in flight is expected to give, and not what the server gave before both
    expect(quantities()).toEqual([2, 5]);
    expect(change.error()?.message).toBe('declined');

    saves[0]!.resolve();
    await first;
    expect(quantities()).toEqual([2, 5]);
    requests[1]!.resolve([
      { id: 1, quantity: 2 },
      { id: 2, quantity: 5 },
    ]);
    await settled();
    expect(quantities()).toEqual([2, 5]);
  });

  test('both saves throw: the line is what the cart loaded, whichever throws first', async () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const { saves, change, quantities } = await cart();
      const calls = [change(1, 2), change(1, 3)];
      for (const i of order) {
        saves[i]!.reject(new Error('declined'));
        expect(await calls[i]).toBe(false);
      }
      expect(quantities()).toEqual([1, 5]);
    }
  });

  test('an earlier save that throws while the later one is in flight changes nothing that shows', async () => {
    const { requests, saves, change, quantities } = await cart();
    const first = change(1, 2);
    const second = change(1, 3);
    saves[0]!.reject(new Error('declined'));
    expect(await first).toBe(false);
    expect(quantities()).toEqual([3, 5]);
    saves[1]!.resolve();
    await second;
    requests[1]!.resolve([
      { id: 1, quantity: 3 },
      { id: 2, quantity: 5 },
    ]);
    await settled();
    expect(quantities()).toEqual([3, 5]);
  });

  test('three saves of one line: the latest that has not thrown is what shows', async () => {
    const { requests, saves, change, quantities } = await cart();
    const calls = [change(1, 2), change(1, 3), change(1, 4)];
    expect(quantities()).toEqual([4, 5]);
    saves[2]!.reject(new Error('declined'));
    await calls[2];
    expect(quantities()).toEqual([3, 5]);
    // The second save is in: the first choice, still in flight, is not shown again
    saves[1]!.resolve();
    await calls[1];
    requests[1]!.resolve([
      { id: 1, quantity: 3 },
      { id: 2, quantity: 5 },
    ]);
    await settled();
    expect(quantities()).toEqual([3, 5]);
    saves[0]!.reject(new Error('declined'));
    await calls[0];
    expect(quantities()).toEqual([3, 5]);
  });

  test('a value with another key, and a value without one, stay', async () => {
    const { lines, requests, saves, change, quantities } = await cart();
    const wait = deferred();
    const double = action(async () => {
      const _o = __opt();
      _o(lines, (shown) => shown.map((line) => ({ ...line, quantity: line.quantity * 2 })));
      await wait.promise;
    });
    const doubled = double();
    const one = change(1, 2);
    const two = change(2, 6);
    // In the order they were given: doubled, then each line's choice
    expect(quantities()).toEqual([2, 6]);
    const again = change(2, 7);
    expect(quantities()).toEqual([2, 7]);

    for (const save of saves) save.resolve();
    wait.resolve();
    await Promise.all([doubled, one, two, again]);
    requests.at(-1)!.resolve([
      { id: 1, quantity: 2 },
      { id: 2, quantity: 7 },
    ]);
    await settled();
    expect(quantities()).toEqual([2, 7]);
  });
});
