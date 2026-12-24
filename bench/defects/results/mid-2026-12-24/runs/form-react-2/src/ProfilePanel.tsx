import { useEffect, useRef, useState } from 'react';
import { fetchPerson, type Profile } from './api.js';
import { ProfileForm } from './ProfileForm.js';

type Loaded = { profile: Profile } | { error: string } | null;

/** Loads one person's profile. Keyed by the person's id, so an answer for an earlier pick is dropped. */
export function ProfilePanel({ id, onTaken }: { id: number; onTaken: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [attempt, setAttempt] = useState(0);
  // Kept across StrictMode's second run of the effect, so that each attempt asks once.
  const request = useRef<Promise<Profile> | null>(null);

  useEffect(() => {
    let current = true;
    request.current ??= fetchPerson(id);
    request.current.then(
      (profile) => {
        if (current) setLoaded({ profile });
      },
      (error: Error) => {
        if (current) setLoaded({ error: error.message });
      },
    );
    return () => {
      current = false;
    };
  }, [id, attempt]);

  if (loaded === null) return <p>loading profile</p>;
  if ('error' in loaded) {
    return (
      <>
        <p>profile error: {loaded.error}</p>
        <button
          type="button"
          data-testid="retry-profile"
          onClick={() => {
            request.current = null;
            setLoaded(null);
            setAttempt((n) => n + 1);
          }}
        >
          Retry
        </button>
      </>
    );
  }
  return <ProfileForm loaded={loaded.profile} onTaken={onTaken} />;
}
