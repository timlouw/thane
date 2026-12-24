import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPeople, type Person } from './api.js';

type State = { rows: Person[] | null; error: string | null };

export function usePeople() {
  const [state, setState] = useState<State>({ rows: null, error: null });
  const latest = useRef(0);

  // Only the answer to the newest request counts, so an older list never replaces a newer one.
  const reload = useCallback(() => {
    const request = ++latest.current;
    setState((s) => ({ rows: s.rows, error: null }));
    fetchPeople().then(
      (rows) => {
        if (request === latest.current) setState({ rows, error: null });
      },
      (error: Error) => {
        if (request === latest.current) setState((s) => ({ rows: s.rows, error: error.message }));
      },
    );
  }, []);

  // The ref outlives StrictMode's second run of the effect, so the page asks once.
  useEffect(() => {
    if (latest.current === 0) reload();
  }, [reload]);

  return { ...state, reload };
}
