/**
 * When an effect runs again. A dependency that notifies puts the effect in a queue, which is run when the
 * outermost notification ends, after the computeds' notifications; a run asked for when no signal was written
 * since the last one started is left out. So an effect runs once for a batch or a cascade that changes several
 * of the signals it reads, and after the subscribers of the signal that reached it. A `.subscribe()`
 * subscriber keeps its order and its count (notification-order.test.ts).
 */
import { describe, expect, test } from 'bun:test';
import { batch, computed, effect, onCleanup, signal } from './signal.js';

describe('an effect runs once for the writes it has not read yet', () => {
  test('a batch that sets two of its signals: one run, with both values', () => {
    const a = signal(1);
    const b = signal(2);
    const seen: string[] = [];
    const stop = effect(() => void seen.push(`${a()}+${b()}`));

    batch(() => {
      a(10);
      b(20);
    });
    expect(seen).toEqual(['1+2', '10+20']);
    stop();
  });

  test('batches inside a batch, and a signal set several times', () => {
    const a = signal(1);
    const b = signal(2);
    const c = signal(3);
    const seen: number[] = [];
    const stop = effect(() => void seen.push(a() + b() + c()));

    batch(() => {
      a(10);
      batch(() => {
        b(20);
        c(30);
      });
      a(100);
    });
    expect(seen).toEqual([6, 150]);
    stop();
  });

  test("a cascade: a subscriber's writes to two more of its signals", () => {
    const a = signal(1);
    const b = signal(0);
    const c = signal(0);
    const seen: string[] = [];
    a.subscribe((v) => {
      b(v * 2);
      c(v * 3);
    }, true);
    const stop = effect(() => void seen.push(`${a()} ${b()} ${c()}`));

    a(5);
    expect(seen).toEqual(['1 0 0', '5 10 15']);
    stop();
  });

  test('a signal and a computed of it, and two computeds of one signal', () => {
    const a = signal(1);
    const double = computed(() => a() * 2);
    const triple = computed(() => a() * 3);
    const seen: string[] = [];
    const stop = effect(() => void seen.push(`${a()} ${double()} ${triple()}`));

    a(2);
    expect(seen).toEqual(['1 2 3', '2 4 6']);
    stop();
  });

  test('a computed of two signals that a batch sets', () => {
    const a = signal(1);
    const b = signal(2);
    const sum = computed(() => a() + b());
    const seen: number[] = [];
    const stop = effect(() => void seen.push(sum()));

    batch(() => {
      a(10);
      b(20);
    });
    expect(seen).toEqual([3, 30]);
    stop();
  });

  test('two writes that are not batched are two runs', () => {
    const a = signal(1);
    const b = signal(2);
    const seen: string[] = [];
    const stop = effect(() => void seen.push(`${a()}+${b()}`));

    a(10);
    b(20);
    expect(seen).toEqual(['1+2', '10+2', '10+20']);
    stop();
  });

  test('a write of the value a signal has is no run', () => {
    const a = signal(1);
    let runs = 0;
    const stop = effect(() => {
      runs++;
      a();
    });
    a(1);
    batch(() => a(1));
    expect(runs).toBe(1);
    stop();
  });

  test('an effect created in a batch has read the writes before it: the flush does not run it again', () => {
    const a = signal(1);
    const seen: number[] = [];
    let stop = (): void => {};
    batch(() => {
      a(2);
      stop = effect(() => void seen.push(a()));
    });
    expect(seen).toEqual([2]);
    a(3);
    expect(seen).toEqual([2, 3]);
    stop();
  });
});

describe('an effect runs when the notification that reached it has ended', () => {
  test("after the signal's subscribers, the ones subscribed after the effect included", () => {
    const a = signal(1);
    const log: string[] = [];
    const stop = effect(() => void log.push(`effect ${a()}`));
    a.subscribe((v) => log.push(`subscriber ${v}`), true);
    log.length = 0;

    a(2);
    expect(log).toEqual(['subscriber 2', 'effect 2']);
    stop();
  });

  test("after the subscribers of a cascade's signals, and of a computed", () => {
    const a = signal(1);
    const b = signal(0);
    const double = computed(() => a() * 2);
    const log: string[] = [];
    const stop = effect(() => void log.push(`effect ${a()} ${b()}`));
    a.subscribe((v) => b(v + 1), true);
    b.subscribe((v) => log.push(`b ${v}`), true);
    double.subscribe((v) => log.push(`double ${v}`), true);
    log.length = 0;

    a(5);
    expect(log).toEqual(['b 6', 'double 10', 'effect 5 6']);
    stop();
  });

  test('in a batch: after the subscribers of the first of its signals to notify, with every value the batch wrote', () => {
    const a = signal(1);
    const b = signal(2);
    const log: string[] = [];
    const stop = effect(() => void log.push(`effect ${a()} ${b()}`));
    a.subscribe((v) => log.push(`a ${v}`), true);
    b.subscribe((v) => log.push(`b ${v}`), true);
    log.length = 0;

    batch(() => {
      a(10);
      b(20);
    });
    expect(log).toEqual(['a 10', 'effect 10 20', 'b 20']);
    stop();
  });

  test('two effects on one signal run in the order they were created', () => {
    const a = signal(1);
    const log: string[] = [];
    const first = effect(() => void log.push(`first ${a()}`));
    const second = effect(() => void log.push(`second ${a()}`));
    log.length = 0;

    a(2);
    expect(log).toEqual(['first 2', 'second 2']);
    first();
    second();
  });

  test('subscribers are called once each, in their order, as without an effect', () => {
    const a = signal(1);
    const b = signal(2);
    const log: string[] = [];
    a.subscribe((v) => log.push(`a1 ${v}`), true);
    const stop = effect(() => void (a(), b()));
    b.subscribe((v) => log.push(`b1 ${v}`), true);
    a.subscribe((v) => log.push(`a2 ${v}`), true);

    batch(() => {
      b(20);
      a(10);
    });
    expect(log).toEqual(['b1 20', 'a1 10', 'a2 10']);
    stop();
  });
});

describe('what an effect writes', () => {
  test('is notified when its run has ended, as a write in a subscriber is', () => {
    const a = signal(1);
    const out = signal(0);
    const log: string[] = [];
    out.subscribe((v) => log.push(`out ${v}`), true);
    const stop = effect(() => {
      out(a() * 2);
      log.push(`ran ${a()}`);
    });
    log.length = 0;

    a(2);
    expect(log).toEqual(['ran 2', 'out 4']);
    stop();
  });

  test('reaches an effect that reads it, which runs once after the writer', () => {
    const a = signal(1);
    const b = signal(0);
    const log: string[] = [];
    const reader = effect(() => void log.push(`reader ${a()} ${b()}`));
    const writer = effect(() => {
      b(a() * 2);
      log.push(`writer ${a()}`);
    });
    log.length = 0;

    a(2);
    // The writer's first run wrote b once it followed a, so the reader follows a after it and hears of both at once
    expect(log).toEqual(['writer 2', 'reader 2 4']);
    reader();
    writer();
  });

  test('a signal it reads itself, in its first run: it runs again too', () => {
    const page = signal(9);
    const seen: number[] = [];
    const stop = effect(() => {
      seen.push(page());
      if (page() > 3) page(3);
    });
    expect(seen).toEqual([9, 3]);
    stop();
  });

  test('a signal it reads itself: it runs again with what it wrote, and settles', () => {
    const a = signal(1);
    const seen: number[] = [];
    const stop = effect(() => {
      seen.push(a());
      if (a() > 10) a(10);
    });

    a(15);
    expect(seen).toEqual([1, 15, 10]);
    expect(a()).toBe(10);
    stop();
  });
});

describe('an effect that is gone, or new, while runs wait', () => {
  test('one disposed by an effect that runs before it does not run', () => {
    const a = signal(1);
    const log: string[] = [];
    let stopSecond = (): void => {};
    const first = effect(() => {
      log.push(`first ${a()}`);
      if (a() === 2) stopSecond();
    });
    stopSecond = effect(() => void log.push(`second ${a()}`));
    log.length = 0;

    a(2);
    expect(log).toEqual(['first 2']);
    first();
  });

  test('one disposed by a subscriber of the signal that reached it does not run', () => {
    const a = signal(1);
    let runs = 0;
    const stop = effect(() => {
      runs++;
      a();
    });
    a.subscribe(() => stop(), true);

    a(2);
    expect(runs).toBe(1);
  });

  test('an effect an effect creates is disposed when the outer one runs again, and runs no more', () => {
    const a = signal(1);
    const b = signal(1);
    const log: string[] = [];
    const stop = effect(() => {
      const outer = a();
      effect(() => void log.push(`inner ${outer} ${b()}`));
    });
    log.length = 0;

    a(2);
    expect(log).toEqual(['inner 2 1']);
    b(2);
    expect(log).toEqual(['inner 2 1', 'inner 2 2']);
    stop();
    b(3);
    expect(log).toHaveLength(2);
  });

  test('its cleanup runs before the one run of a batch', () => {
    const a = signal(1);
    const b = signal(2);
    const log: string[] = [];
    const stop = effect(() => {
      const sum = a() + b();
      log.push(`run ${sum}`);
      onCleanup(() => log.push(`cleanup ${sum}`));
    });

    batch(() => {
      a(10);
      b(20);
    });
    stop();
    expect(log).toEqual(['run 3', 'cleanup 3', 'run 30', 'cleanup 30']);
  });
});
