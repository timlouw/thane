import { useEffect, useRef, useState } from 'react';
import { fetchPerson, type Profile as Person } from './api.js';
import { ProfileForm } from './ProfileForm';

type Load = { person: Person } | { error: string } | null;

export function Profile({ id, onSaved }: { id: number; onSaved: () => void }) {
  const [load, setLoad] = useState<Load>(null);
  const [attempt, setAttempt] = useState(0);
  const request = useRef<Promise<Person> | null>(null);

  useEffect(() => {
    let live = true;
    // Reused when StrictMode runs the effect again, so each attempt asks once.
    request.current ??= fetchPerson(id);
    request.current.then(
      (person) => {
        if (live) setLoad({ person });
      },
      (error: Error) => {
        if (live) setLoad({ error: error.message });
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  if (load === null) return <p>loading profile</p>;
  if ('error' in load) {
    const retry = () => {
      request.current = null;
      setLoad(null);
      setAttempt((n) => n + 1);
    };
    return (
      <>
        <p>profile error: {load.error}</p>
        <button type="button" data-testid="retry-profile" onClick={retry}>
          Retry
        </button>
      </>
    );
  }
  return <ProfileForm initial={load.person} onSaved={onSaved} />;
}
