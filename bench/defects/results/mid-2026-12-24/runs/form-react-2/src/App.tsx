import { useState } from 'react';
import { usePeople } from './People.js';
import { ProfilePanel } from './ProfilePanel.js';

export default function App() {
  const { rows, error, reload } = usePeople();
  const [picked, setPicked] = useState<number | null>(null);

  return (
    <main>
      <section data-testid="people">
        {rows === null ? (
          error === null ? (
            <p>loading people</p>
          ) : (
            <>
              <p>people error: {error}</p>
              <button type="button" data-testid="retry-people" onClick={reload}>
                Retry
              </button>
            </>
          )
        ) : (
          <>
            <button type="button" data-testid="refresh" onClick={reload}>
              Refresh
            </button>
            {error !== null && <p>could not refresh: {error}</p>}
            <ul>
              {rows.map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    data-testid="person"
                    aria-current={person.id === picked ? 'true' : undefined}
                    onClick={() => setPicked(person.id)}
                  >
                    {person.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section data-testid="profile">
        {picked === null ? <p>pick a person</p> : <ProfilePanel key={picked} id={picked} onTaken={reload} />}
      </section>
    </main>
  );
}
