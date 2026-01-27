export type Signal<T> = {
  (newValue?: T): T;
  subscribe: (callback: (val: T) => void, skipInitial?: boolean) => () => void;
};

export const signal = <T>(initialValue: T): Signal<T> => {
  let value = initialValue;
  let subscribers: ((val: T) => void)[] | null = null;

  function reactiveFunction(newValue?: T): T {
    if (arguments.length === 0) {
      return value;
    }
    if (value !== newValue) {
      value = newValue!;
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