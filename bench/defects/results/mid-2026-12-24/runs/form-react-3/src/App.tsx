import { useState } from 'react';
import { PeopleList } from './PeopleList';
import { Profile } from './Profile';
import { usePeople } from './usePeople';

export default function App() {
  const people = usePeople();
  const [pickedId, setPickedId] = useState<number | null>(null);

  return (
    <main>
      <PeopleList people={people} pickedId={pickedId} onPick={setPickedId} />
      <section data-testid="profile">
        {pickedId === null ? (
          <p>pick a person</p>
        ) : (
          // Keyed by person: picking another one drops the form, and whatever is still in the air for it.
          <Profile key={pickedId} id={pickedId} onSaved={people.reload} />
        )}
      </section>
    </main>
  );
}
