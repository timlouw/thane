import { useEffect, useRef, useState } from 'react';
import { fetchPeople, type Person } from './api.js';

/** `people` is null until a first answer; `error` is that of the latest request. */
export function usePeople() {
  const [list, setList] = useState<{ people: Person[] | null; error: string | null }>({
    people: null,
    error: null,
  });
  const asked = useRef(0);
  const shown = useRef(0);

  // Uses only refs and state setters, so any render's copy does the same.
  function request() {
    const turn = ++asked.current;
    fetchPeople().then(
      (people) => {
        if (turn < shown.current) return;
        shown.current = turn;
        setList((old) => ({ people, error: turn === asked.current ? null : old.error }));
      },
      (error: Error) => {
        if (turn !== asked.current) return;
        setList((old) => ({ ...old, error: error.message }));
      },
    );
  }

  function ask() {
    setList((old) => ({ ...old, error: null }));
    request();
  }

  // Once, although StrictMode runs effects twice.
  useEffect(() => {
    if (asked.current === 0) request();
  }, []);

  return { ...list, ask };
}
