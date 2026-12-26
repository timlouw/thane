/**
 * A signal written while a computed works out its value: an error in a development build, which these tests run
 * as (`__THANE_DEV__` is not defined here). The build reports the write it can see in the computed's function
 * (THANE418, src/compiler/plugins/thane-linter/no-write-in-computed.test.ts); these are the writes a function
 * the computed calls makes. A production build has none of this: e2e/tests/hardening.spec.ts shows both.
 */
import { describe, expect, test } from 'bun:test';
import { __registerComponent } from './component.js';
import { __owning, batch, computed, effect, signal, untrack, type Owner } from './signal.js';

const flushMicrotasks = () => new Promise((resolve) => queueMicrotask(resolve));

const WRITTEN = '[thane] A signal is written while the computed `';
const ADVICE =
  ' works out its value. A computed only reads signals: make what is written a computed of its own, ' +
  'or write it in the handler or action that makes the change.';

describe('a signal written while a computed works out its value', () => {
  test('a write a called function makes is an error the read throws, which names the computed', () => {
    const n = signal(1);
    const other = signal(0);
    const record = (value: number): number => other(value);
    const dbl = computed(() => record(n()) * 2);

    expect(() => dbl()).toThrow(WRITTEN + '() => record(n()) * 2`' + ADVICE);
    // Nothing was written
    expect(other()).toBe(0);
  });

  test('a write of the value the signal already has is one too', () => {
    const other = signal(0);
    const same = computed(() => other(0));
    expect(() => same()).toThrow(WRITTEN);
  });

  test('a long function is quoted cut short, on one line', () => {
    const other = signal(0);
    const firstName = signal('Ada');
    const lastName = signal('Lovelace');
    const long = computed(() => {
      const fullName = firstName() + ' ' + lastName();
      const initials = firstName().charAt(0) + lastName().charAt(0);
      return other(fullName.length + initials.length);
    });
    let message = '';
    try {
      long();
    } catch (error) {
      message = (error as Error).message;
    }
    const quoted = message.slice(WRITTEN.length, message.indexOf('`', WRITTEN.length));
    expect(quoted).toHaveLength(80);
    expect(quoted).toEndWith('…');
    expect(quoted).not.toContain('\n');
    expect(quoted).toStartWith('() => { const fullName = firstName() + ');
  });

  test("the computed of a component's setup or onMount is named with the component", () => {
    const other = signal(0);
    const reads: (() => number)[] = [];
    const ref = __registerComponent(
      '_price-tag',
      () => {
        reads.push(computed(() => other(1)));
        // An effect of the setup creates one
        effect(() => void reads.push(computed(() => other(2))));
        return { onMount: () => void reads.push(computed(() => other(3))) };
      },
      { content: { cloneNode: () => ({ querySelectorAll: () => [] }) } } as unknown as HTMLTemplateElement,
    );
    ref.__f({ classList: { add: () => {} }, append: () => {} } as unknown as HTMLElement);

    expect(reads).toHaveLength(3);
    for (const [index, read] of reads.entries()) {
      expect(read).toThrow(`${WRITTEN}() => other(${index + 1})\` of the component \`price-tag\`${ADVICE}`);
    }
  });

  test('a computed made outside a component is named by its function alone', () => {
    const other = signal(0);
    const owner: Owner = [];
    const owned = __owning(owner, () => computed(() => other(1)));
    expect(() => owned()).toThrow(WRITTEN + '() => other(1)`' + ADVICE);
  });

  test('untrack() inside the computed does not make the write one of something else', () => {
    const other = signal(0);
    const quiet = computed(() => untrack(() => other(1)));
    expect(() => quiet()).toThrow(WRITTEN);
  });

  test('a batch inside the computed does not either', () => {
    const other = signal(0);
    const batched = computed(() => batch(() => other(1)));
    expect(() => batched()).toThrow(WRITTEN);
  });

  test('a computed read inside a computed: the write after it is still in the outer one', () => {
    const n = signal(1);
    const other = signal(0);
    const inner = computed(() => n() + 1);
    const outer = computed(() => {
      const value = inner();
      other(value);
      return value;
    });
    expect(inner()).toBe(2);
    expect(() => outer()).toThrow(WRITTEN + '() => { const value = inner(); other(value); return value; }`');
  });

  test('the error names the computed whose function the write is reached from, the innermost', () => {
    const other = signal(0);
    const inner = computed(() => other(1));
    const outer = computed(() => inner() + 1);
    expect(() => outer()).toThrow(WRITTEN + '() => other(1)`');
  });

  test('a write in a later evaluation, for a subscriber: reported after its notification, as any error there is', () => {
    const n = signal(1);
    const other = signal(0);
    const guarded = computed(() => (n() > 1 ? other(n()) : n()));
    const seen: number[] = [];
    guarded.subscribe((value) => seen.push(value), true);

    const original = globalThis.queueMicrotask;
    const queued: (() => void)[] = [];
    globalThis.queueMicrotask = (task: () => void) => void queued.push(task);
    try {
      n(2);
    } finally {
      globalThis.queueMicrotask = original;
    }
    expect(queued).toHaveLength(1);
    expect(queued[0]).toThrow(WRITTEN + '() => n() > 1 ? other(n()) : n()`' + ADVICE);
    expect(seen).toEqual([1]);
    expect(other()).toBe(0);
  });

  test('the computed gives its value again once its function no longer writes', () => {
    const n = signal(1);
    const other = signal(0);
    const guarded = computed(() => (n() > 1 ? n() : other(n())));
    expect(() => guarded()).toThrow(WRITTEN);
    n(5);
    expect(guarded()).toBe(5);
  });
});

describe('a signal written while no computed works out its value', () => {
  test('a write after a computed was read, and after one threw', () => {
    const n = signal(1);
    const other = signal(0);
    const dbl = computed(() => n() * 2);
    const broken = computed(() => {
      if (n() > 0) throw new Error('broken');
      return 0;
    });
    expect(dbl()).toBe(2);
    expect(() => broken()).toThrow('broken');
    other(5);
    n(2);
    expect(other()).toBe(5);
    expect(dbl()).toBe(4);
  });

  test('an effect that reads a computed and writes a signal', async () => {
    const n = signal(1);
    const other = signal(0);
    const dbl = computed(() => n() * 2);
    const dispose = effect(() => void other(dbl() + 1));
    expect(other()).toBe(3);
    n(2);
    await flushMicrotasks();
    expect(other()).toBe(5);
    dispose();
  });

  test('a subscriber of a computed writes a signal', () => {
    const n = signal(1);
    const other = signal(0);
    const dbl = computed(() => n() * 2);
    dbl.subscribe((value) => void other(value), true);
    n(3);
    expect(other()).toBe(6);
  });

  test('a function the computed made writes when it is called later', () => {
    const n = signal(1);
    const other = signal(0);
    const model = computed(() => ({ value: n(), pick: () => other(n()) }));
    model().pick();
    expect(other()).toBe(1);
  });

  test('a signal the computed creates is not written by being created', () => {
    const n = signal(1);
    const made = computed(() => signal(n() * 2));
    expect(made()()).toBe(2);
  });
});
