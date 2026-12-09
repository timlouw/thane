/**
 * `__track`, which compiled code gives the update of a binding it cannot follow by reading its expression: it
 * runs now and again when a signal it read changes, as an effect (it is one), and is disposed by the bindings
 * it is one of, not by the setup or the effect that is running when it is made.
 */
import { describe, expect, test } from 'bun:test';
import { __owning, __track, batch, effect, onCleanup, signal } from './signal.js';

/** Live subscribers of a signal */
const live = (source: unknown): number =>
  (source as { _s: unknown[] })._s.filter((callback) => callback != null).length;

describe('__track', () => {
  test('runs at once, and again when a signal its function read has changed', () => {
    const price = signal(10);
    const currency = signal('EUR');
    const fmt = (n: number): string => `${n} ${currency()}`;
    const shown: string[] = [];
    __track(() => void shown.push(fmt(price())));
    expect(shown).toEqual(['10 EUR']);
    currency('USD');
    price(12);
    expect(shown).toEqual(['10 EUR', '10 USD', '12 USD']);
  });

  test('follows the signals of its last run only', () => {
    const local = signal(true);
    const a = signal('a');
    const b = signal('b');
    const shown: string[] = [];
    __track(() => void shown.push(local() ? a() : b()));
    b('b2');
    expect(shown).toEqual(['a']);
    local(false);
    a('a2');
    expect(shown).toEqual(['a', 'b2']);
    expect([live(a), live(b)]).toEqual([0, 1]);
  });

  test('runs once for a batch, after the subscribers of the signal that changed', () => {
    const first = signal(1);
    const second = signal(1);
    const order: string[] = [];
    __track(() => void order.push(`tracked ${first()} ${second()}`));
    first.subscribe((value) => void order.push(`subscriber ${value}`), true);
    order.length = 0;
    batch(() => {
      first(2);
      second(2);
    });
    expect(order).toEqual(['subscriber 2', 'tracked 2 2']);
  });

  test('is not owned by the setup that is running: only its own dispose ends it', () => {
    const source = signal(0);
    const owned: (() => void)[] = [];
    let runs = 0;
    const dispose = __owning(owned, () =>
      __track(() => {
        source();
        runs++;
      }),
    );
    expect(owned).toEqual([]);
    source(1);
    expect(runs).toBe(2);
    dispose();
    source(2);
    expect(runs).toBe(2);
    expect(live(source)).toBe(0);
  });

  test('is not owned by an effect whose run makes it: it is still there when that effect runs again', () => {
    const outer = signal(0);
    const inner = signal(0);
    const seen: number[] = [];
    const disposes: (() => void)[] = [];
    const stop = effect(() => {
      outer();
      if (disposes.length === 0) disposes.push(__track(() => void seen.push(inner())));
    });
    outer(1);
    inner(5);
    expect(seen).toEqual([0, 5]);
    stop();
    inner(6);
    expect(seen).toEqual([0, 5, 6]);
    disposes[0]!();
    expect(live(inner)).toBe(0);
  });

  test('what its function creates is its own, and goes before the next run and on dispose', () => {
    const source = signal(0);
    const ended: number[] = [];
    const dispose = __track(() => {
      const value = source();
      onCleanup(() => void ended.push(value));
    });
    source(1);
    expect(ended).toEqual([0]);
    dispose();
    expect(ended).toEqual([0, 1]);
  });
});
