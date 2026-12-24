import { useState } from 'react';
import { Profile } from './Profile';
import { usePeople } from './usePeople';

export default function App() {
  const { people, error, ask } = usePeople();
  const [picked, setPicked] = useState<number | null>(null);

  return (
    <main>
      <section data-testid="people">
        {people === null ? (
          error === null ? (
            <p>loading people</p>
          ) : (
            <>
              <p>people error: {error}</p>
              <button type="button" data-testid="retry-people" onClick={ask}>
                Retry
              </button>
            </>
          )
        ) : (
          <>
            {error !== null && <p>could not refresh: {error}</p>}
            <ul>
              {people.map((person) => (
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
        <button type="button" data-testid="refresh" onClick={ask}>
          Refresh
        </button>
      </section>
      <section data-testid="profile">
        {picked === null ? <p>pick a person</p> : <Profile key={picked} id={picked} onSaved={ask} />}
      </section>
    </main>
  );
}
