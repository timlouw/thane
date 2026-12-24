import { useEffect, useState } from 'react';

export type Answer<T> =
  | { status: 'loading' }
  | { status: 'ok'; value: T }
  | { status: 'error'; message: string };

// One backend call per request object, also when StrictMode runs the effect twice.
const sent = new WeakMap<object, Promise<unknown>>();

function sendOnce<R extends object, T>(request: R, send: (request: R) => Promise<T>): Promise<T> {
  let promise = sent.get(request) as Promise<T> | undefined;
  if (!promise) {
    promise = send(request);
    sent.set(request, promise);
  }
  return promise;
}

/**
 * The answer to `request`. A new request object asks the backend again, and only the answer to the
 * current object is ever returned. `send` must keep its identity between renders.
 */
export function useAnswer<R extends object, T>(
  request: R | null,
  send: (request: R) => Promise<T>,
): Answer<T> {
  const [answered, setAnswered] = useState<{ request: R; answer: Answer<T> } | null>(null);

  useEffect(() => {
    if (!request) return;
    let current = true;
    sendOnce(request, send).then(
      (value) => {
        if (current) setAnswered({ request, answer: { status: 'ok', value } });
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        if (current) setAnswered({ request, answer: { status: 'error', message } });
      },
    );
    return () => {
      current = false;
    };
  }, [request, send]);

  return answered && answered.request === request ? answered.answer : { status: 'loading' };
}
