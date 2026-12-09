/**
 * Reactivity findings that need no browser. Each test asserts the correct behaviour; one that is still
 * open is `test.failing`, which passes while the assertion fails and fails once it holds, so the fix has
 * to remove the marker. The findings a page shows are in e2e/tests/findings.spec.ts.
 */
import { describe, expect, test } from 'bun:test';
import { batch, effect, signal } from './signal.js';

describe('Finding 8: an effect and a batch', () => {
  // It ran once for each signal the batch changed. How an effect is scheduled is in effect-scheduling.test.ts
  test('an effect that reads two signals runs once when a batch sets both', () => {
    const a = signal(1);
    const b = signal(2);
    let runs = 0;
    const stop = effect(() => {
      runs++;
      a();
      b();
    });
    expect(runs).toBe(1);

    batch(() => {
      a(10);
      b(20);
    });
    stop();
    expect(runs - 1).toBe(1);
  });
});
