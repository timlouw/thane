/**
 * Async computeds of a module without a template: a store's. `settings` reads `size` after its `await`.
 */
import { computed, signal } from 'thane';

/** Answers after a turn of the timers, as a request does, and rejects when its signal is aborted first */
export const later = <T>(value: T, signal?: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(value), 10);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

export const size = signal(12);

export const settings = computed(async (signal) => {
  const theme = await later('dark', signal);
  return { theme, size: size() };
});
