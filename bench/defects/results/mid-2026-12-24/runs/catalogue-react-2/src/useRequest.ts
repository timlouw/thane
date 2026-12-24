import { useEffect, useEffectEvent, useState } from 'react';

export type Answer<T> = { ok: true; value: T } | { ok: false; message: string };

/**
 * Runs `send` once for each new `request` object and returns its answer, or null while it is in the air.
 * An answer to any request but the current one is dropped. A new object with the same contents asks again.
 */
export function useRequest<R extends object, T>(
  request: R | null,
  send: (request: R) => Promise<T>,
  onValue?: (value: T) => void,
): Answer<T> | null {
  const [settled, setSettled] = useState<{ request: R; answer: Answer<T> } | null>(null);

  const start = useEffectEvent((current: R) => send(current));
  const arrived = useEffectEvent((value: T) => onValue?.(value));

  useEffect(() => {
    if (request === null) return;
    let dropped = false;
    start(request).then(
      (value) => {
        if (dropped) return;
        setSettled({ request, answer: { ok: true, value } });
        arrived(value);
      },
      (error: unknown) => {
        if (dropped) return;
        const message = error instanceof Error ? error.message : String(error);
        setSettled({ request, answer: { ok: false, message } });
      },
    );
    return () => {
      dropped = true;
    };
  }, [request]);

  return settled !== null && settled.request === request ? settled.answer : null;
}
