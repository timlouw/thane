import { useEffect, useRef, useState } from 'react';
import { fetchPeople, type Person } from './api.js';

/** The list of people. Only the answer to the latest request is used. */
export function usePeople() {
  const [state, setState] = useState<{ rows: Person[] | null; error: string | null }>({
    rows: null,
    error: null,
  });
  const latest = useRef(0);

  function request() {
    const mine = ++latest.current;
    fetchPeople().then(
      (rows) => {
        if (mine === latest.current) setState({ rows, error: null });
      },
      (error: Error) => {
        if (mine === latest.current) setState((s) => ({ rows: s.rows, error: error.message }));
      },
    );
  }

  function reload() {
    setState((s) => ({ rows: s.rows, error: null }));
    request();
  }

  useEffect(() => {
    // Asked once, also when StrictMode runs this effect twice.
    if (latest.current === 0) request();
  }, []);

  return { ...state, reload };
}
