export type Signal<T> = {
  (newValue?: T): T;
  subscribe: (callback: (val: T) => void, skipInitial?: boolean) => () => void;
};

/**
 * Lightweight signal implementation optimized for performance.
 * 
 * Key optimizations:
 * - Synchronous updates (no batching overhead) - matches vanillajs performance
 * - Array-based subscribers (faster iteration than Set)
 * - Minimal closure allocations
 * - Direct callback invocation without intermediate scheduling
 */
export const signal = <T>(initialValue: T): Signal<T> => {
  let value = initialValue;
  // Use array instead of Set for faster iteration (no iterator allocation)
  let subscribers: ((val: T) => void)[] | null = null;

  function reactiveFunction(newValue?: T): T {
    // Use arguments.length to distinguish "no argument" from "undefined passed"
    if (arguments.length === 0) {
      return value;
    }
    if (value !== newValue) {
      value = newValue!;
      // Synchronous updates - direct DOM manipulation like vanillajs
      if (subscribers) {
        const subs = subscribers;
        for (let i = 0, len = subs.length; i < len; i++) {
          subs[i]!(value);
        }
      }
    }
    return value;
  }

  (reactiveFunction as Signal<T>).subscribe = (callback: (val: T) => void, skipInitial?: boolean) => {
    if (!subscribers) subscribers = [];
    subscribers.push(callback);
    if (!skipInitial) {
      callback(value);
    }
    return () => {
      if (subscribers) {
        const idx = subscribers.indexOf(callback);
        if (idx !== -1) subscribers.splice(idx, 1);
      }
    };
  };

  return reactiveFunction as Signal<T>;
};
