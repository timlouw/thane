import { createEffect, createMemo, createSignal } from 'solid-js';

export type Answer<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  | { status: 'failed'; message: string };

/**
 * Asks the backend each time `request` gives a new object (null: nothing to ask). The result is `loading`
 * until the newest request is answered; answers to older requests are dropped.
 */
export function createAnswer<R extends object, T>(
  request: () => R | null,
  ask: (request: R) => Promise<T>,
  onValue?: (value: T) => void,
): () => Answer<T> {
  const [latestAnswer, setLatestAnswer] = createSignal<{ request: R; answer: Answer<T> } | null>(null);

  createEffect(
    () => request(),
    (asked) => {
      if (asked === null) return;
      let current = true;
      ask(asked).then(
        (value) => {
          if (!current) return;
          setLatestAnswer(() => ({ request: asked, answer: { status: 'ready', value } }));
          onValue?.(value);
        },
        (error: unknown) => {
          if (!current) return;
          const message = error instanceof Error ? error.message : String(error);
          setLatestAnswer(() => ({ request: asked, answer: { status: 'failed', message } }));
        },
      );
      return () => {
        current = false;
      };
    },
  );

  return createMemo((): Answer<T> => {
    const latest = latestAnswer();
    return latest !== null && latest.request === request() ? latest.answer : { status: 'loading' };
  });
}
