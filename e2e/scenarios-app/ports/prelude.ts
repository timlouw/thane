/**
 * What the ports share, as ReactiveScript's scenarios share their prelude: `ask(key)` is a question whose answer
 * the test gives by its key, and `log(…)` records a line the test reads.
 */
type Waiting = { resolve: (value: unknown) => void; reject: (thrown: Error) => void };

const waiting = new Map<string, Waiting[]>();
const logged: string[] = [];

/** Asks a question: a promise that the test settles with `resolve(key, value)` or `reject(key, message)`. */
export const ask = <T = string>(key: string, signal?: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const asked = waiting.get(key) ?? [];
    asked.push({ resolve: resolve as (value: unknown) => void, reject });
    waiting.set(key, asked);
    signal?.addEventListener('abort', () => reject(new Error('aborted')));
  });

export const log = (...values: unknown[]): void => void logged.push(values.join(' '));

const settle = (key: string): Waiting => {
  const asked = waiting.get(key)?.shift();
  if (!asked) throw new Error(`Nothing is asking "${key}"`);
  return asked;
};

(window as unknown as { __scenario: unknown }).__scenario = {
  resolve: (key: string, value: unknown) => settle(key).resolve(value),
  reject: (key: string, message: string) => settle(key).reject(new Error(message)),
  asked: () => [...waiting].filter(([, asked]) => asked.length > 0).map(([key]) => key),
  logged,
};
