/**
 * `linked(fn)`: a signal that starts from a computation, takes a write, and holds the computation's value again
 * once a signal the computation read has changed.
 *
 * What these tests hold it to: it is a signal in every respect (read, write, subscribe, a computed and an effect
 * follow it, a batch notifies once), a read is never behind its sources (in a batch, and for a subscriber that
 * runs before the linked signal has heard of the change), the order of a source's change and a write decides
 * which of the two it holds, and it stops following its sources with what owns it.
 */
import { describe, expect, test } from 'bun:test';
import { __ac } from './async-computed.js';
import { __owning, batch, computed, effect, linked, signal, untrack, type Owner } from './signal.js';

type User = { id: number; name: string };

describe('linked: a signal that starts from a computation', () => {
  test("it holds the function's value, takes a write, and holds the function's value again when a source changes", () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    expect(name()).toBe('Ada');

    expect(name('Grace')).toBe('Grace');
    expect(name()).toBe('Grace');

    user({ id: 2, name: 'Linus' });
    expect(name()).toBe('Linus');
  });

  test('a source that changes takes the written value away when the function gives the value it gave before', () => {
    // A reload after a save that failed: the same name comes back, and what was typed over it goes
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    name('Grace');
    user({ id: 1, name: 'Ada' });
    expect(name()).toBe('Ada');
  });

  test('a write to a source of the value it already has changes nothing: what was written stays', () => {
    const id = signal(1);
    const selected = linked(() => id() * 10);
    selected(99);
    id(1);
    expect(selected()).toBe(99);
  });

  test('subscribers are told of a write and of a reset, each once, and not when the value is the same', () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    const seen: string[] = [];
    name.subscribe((value) => seen.push(value));
    expect(seen).toEqual(['Ada']);

    name('Grace');
    name('Grace');
    expect(seen).toEqual(['Ada', 'Grace']);

    user({ id: 2, name: 'Linus' });
    expect(seen).toEqual(['Ada', 'Grace', 'Linus']);

    // The function's value is the one it holds: nobody is told
    user({ id: 3, name: 'Linus' });
    expect(seen).toEqual(['Ada', 'Grace', 'Linus']);
  });

  test('subscribe with skipInitial, and unsubscribe', () => {
    const source = signal(1);
    const value = linked(() => source());
    const seen: number[] = [];
    const stop = value.subscribe((v) => seen.push(v), true);
    expect(seen).toEqual([]);
    value(5);
    stop();
    value(6);
    source(2);
    expect(seen).toEqual([5]);
  });

  test('a computed and an effect follow it, through a write and through a reset', () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    const shout = computed(() => name().toUpperCase());
    const runs: string[] = [];
    const stop = effect(() => {
      runs.push(name());
    });

    expect(shout()).toBe('ADA');
    name('Grace');
    expect(shout()).toBe('GRACE');
    user({ id: 2, name: 'Linus' });
    expect(shout()).toBe('LINUS');
    expect(runs).toEqual(['Ada', 'Grace', 'Linus']);
    stop();
  });

  test('the function is followed by what it reads on each run: a source it no longer reads changes nothing', () => {
    const useB = signal(false);
    const a = signal('a1');
    const b = signal('b1');
    const value = linked(() => (useB() ? b() : a()));
    expect(value()).toBe('a1');

    b('b2'); // not read
    value('typed');
    b('b3');
    expect(value()).toBe('typed');

    useB(true);
    expect(value()).toBe('b3');
    value('typed again');
    a('a2'); // no longer read
    expect(value()).toBe('typed again');
    b('b4');
    expect(value()).toBe('b4');
  });

  test('a computed as its source: it resets when the computed changes, not when the computed stays the same', () => {
    const count = signal(1);
    const parity = computed(() => count() % 2);
    const value = linked<string>(() => (parity() ? 'odd' : 'even'));
    value('typed');
    count(3); // parity is still 1
    expect(value()).toBe('typed');
    count(4);
    expect(value()).toBe('even');
  });

  test('another linked signal as its source', () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    const greeting = linked(() => `Hello ${name()}`);
    greeting('Hi');
    name('Grace');
    expect(greeting()).toBe('Hello Grace');
    greeting('Hi again');
    user({ id: 2, name: 'Linus' });
    expect(name()).toBe('Linus');
    expect(greeting()).toBe('Hello Linus');
  });

  test('a function that reads no signal gives a signal that is never reset', () => {
    const value = linked(() => 1);
    value(2);
    expect(value()).toBe(2);
  });

  test('untrack() in the function reads without following', () => {
    const followed = signal(1);
    const peeked = signal(10);
    const value = linked(() => followed() + untrack(() => peeked()));
    value(0);
    peeked(20);
    expect(value()).toBe(0);
    followed(2);
    expect(value()).toBe(22);
  });
});

describe('linked: a read is never behind its sources', () => {
  test('in a batch, a read after a source was written is of the function’s value', () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    name('Grace');
    const seen: string[] = [];
    name.subscribe((value) => seen.push(value), true);

    let inBatch = '';
    batch(() => {
      user({ id: 2, name: 'Linus' });
      inBatch = name();
    });
    expect(inBatch).toBe('Linus');
    expect(name()).toBe('Linus');
    // Told once, when the batch ended
    expect(seen).toEqual(['Linus']);
  });

  test('in a batch, a write made after a source changed stays', () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    const seen: string[] = [];
    name.subscribe((value) => seen.push(value), true);
    batch(() => {
      user({ id: 2, name: 'Linus' });
      name('Grace');
    });
    expect(name()).toBe('Grace');
    expect(seen).toEqual(['Grace']);
  });

  test('in a batch, a source changed after a write takes the written value away', () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    batch(() => {
      name('Grace');
      user({ id: 2, name: 'Linus' });
    });
    expect(name()).toBe('Linus');
  });

  test('in a batch, a write of the value it held before the source changed stays too', () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    batch(() => {
      user({ id: 2, name: 'Linus' });
      name('Ada');
    });
    expect(name()).toBe('Ada');
  });

  test('a subscriber of the source that runs before the linked signal hears of the change reads the new value', () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const read: string[] = [];
    let name: ReturnType<typeof linked<string>> | undefined;
    // Subscribed first, so it is called first
    user.subscribe(() => {
      if (name) read.push(name());
    }, true);
    name = linked(() => user().name);
    name('Grace');
    user({ id: 2, name: 'Linus' });
    expect(read).toEqual(['Linus']);
  });

  test('a computed that reads it inside a batch is current, in a development build too', () => {
    // The read brings the linked signal up to date while the computed works out its value: that is the signal's
    // own doing, and not a write the development check refuses
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    const shout = computed(() => name().toUpperCase());
    expect(shout()).toBe('ADA');
    let inBatch = '';
    batch(() => {
      user({ id: 2, name: 'Linus' });
      inBatch = shout();
    });
    expect(inBatch).toBe('LINUS');
  });

  test('an effect that reads the source and the linked signal sees the two agree on every run', () => {
    const user = signal<User>({ id: 1, name: 'Ada' });
    const name = linked(() => user().name);
    const runs: string[] = [];
    const stop = effect(() => {
      runs.push(`${user().name}/${name()}`);
    });
    user({ id: 2, name: 'Linus' });
    expect(runs).toEqual(['Ada/Ada', 'Linus/Linus']);
    stop();
  });
});

describe('linked: errors and ownership', () => {
  test('a function that throws at the start throws from linked()', () => {
    expect(() =>
      linked(() => {
        throw new Error('no value');
      }),
    ).toThrow('no value');
  });

  test('a function that throws on a later run is reported, and the signal keeps its value until a run gives one', async () => {
    const id = signal(1);
    const value = linked(() => {
      if (id() === 2) throw new Error('no value for 2');
      return id() * 10;
    });
    // What a subscriber throws is thrown again in a microtask, for nothing to catch: the test takes it there
    const reported: unknown[] = [];
    const original = globalThis.queueMicrotask;
    globalThis.queueMicrotask = (callback: () => void) =>
      original(() => {
        try {
          callback();
        } catch (error) {
          reported.push(error);
        }
      });
    try {
      id(2);
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      globalThis.queueMicrotask = original;
    }
    expect(reported.map((error) => (error as Error).message)).toEqual(['no value for 2']);
    expect(value()).toBe(10);
    id(3);
    expect(value()).toBe(30);
  });

  test('a signal written in the function is an error in a development build, which names the linked signal', () => {
    const other = signal(0);
    const source = signal(1);
    expect(() => linked(() => other(source()))).toThrow(
      '[thane] A signal is written while the linked signal `() => other(source())` works out its value. ' +
        "A linked signal's function only reads signals: make what is written a computed of its own, or write it in the handler or action that makes the change.",
    );
    expect(other()).toBe(0);
  });

  test('a write to it in a computed is refused like any signal’s', () => {
    const source = signal(1);
    const value = linked(() => source());
    const bad = computed(() => value(5));
    expect(() => bad()).toThrow('[thane] A signal is written while the computed `() => value(5)`');
    expect(value()).toBe(1);
  });

  test('dispose() stops it following its sources: it is a plain signal from then on', () => {
    const source = signal(1);
    const value = linked(() => source());
    value.dispose();
    source(2);
    expect(value()).toBe(1);
    expect(value(7)).toBe(7);
    batch(() => {
      source(3);
      expect(value()).toBe(7);
    });
  });

  test('one created while an owner runs is disposed with it, as a computed is', () => {
    const source = signal(1);
    const owner: Owner = [];
    const value = __owning(owner, () => linked(() => source()));
    expect(owner).toHaveLength(1);
    source(2);
    expect(value()).toBe(2);
    for (const dispose of owner) dispose();
    source(3);
    expect(value()).toBe(2);
  });

  test('a source it stops reading is no longer subscribed to', () => {
    const useB = signal(false);
    const a = signal(1);
    const b = signal(2);
    const slots = (s: unknown) => (s as { _s: unknown[]; _nn: number })._s.length - (s as { _nn: number })._nn;
    const value = linked(() => (useB() ? b() : a()));
    expect([slots(a), slots(b)]).toEqual([1, 0]);
    useB(true);
    expect(value()).toBe(2);
    expect([slots(a), slots(b)]).toEqual([0, 1]);
    value.dispose();
    expect([slots(useB), slots(a), slots(b)]).toEqual([0, 0, 0]);
  });
});

describe('linked: an async computed as its source', () => {
  /** Every promise that is settled has run what waits for it */
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  test('a field that starts from loaded data: the loaded value, what is typed, and the value loaded again', async () => {
    let stored = 'Ada';
    const user = __ac(() => async () => ({ name: stored }));
    const name = linked(() => user()?.name ?? '');
    const seen: string[] = [];
    name.subscribe((value) => seen.push(value), true);

    // Its first read started the load
    expect(name()).toBe('');
    await settled();
    expect(name()).toBe('Ada');

    name('Ada L.');
    stored = 'Ada Lovelace';
    user.reload();
    // While the load runs the computed holds its last value, and the field what was typed
    expect(name()).toBe('Ada L.');
    await settled();
    expect(name()).toBe('Ada Lovelace');

    // Loaded again as it was: another record with the same name takes what was typed away
    name('typed');
    user.reload();
    await settled();
    expect(name()).toBe('Ada Lovelace');
    expect(seen).toEqual(['Ada', 'Ada L.', 'Ada Lovelace', 'typed', 'Ada Lovelace']);

    name.dispose();
    user.dispose();
  });
});
