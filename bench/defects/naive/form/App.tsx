// The naive profile form: what a first try gives. It passes the checker and the visible tests, and has the defects
// the hidden tests look for: the profile is loaded by an effect on the person picked, which a new list replaces
// (so the profile is read again and the form filled again), with no check that the answer is still wanted; one
// `saving` flag and one status for whatever form shows; a dirty flag set by typing; and a save that keeps what was
// typed rather than what the server answered.
import { useEffect, useState } from 'react';
import { type FieldErrors, type Person, type Profile, fetchPeople, fetchPerson, savePerson } from './api.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function App() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState('');
  const [selected, setSelected] = useState<Person | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [dirty, setDirty] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  const loadPeople = () => {
    fetchPeople()
      .then((list) => {
        setPeople(list);
        setPeopleError(null);
        // keep the person picked up to date with the list
        setSelected((current) => (current ? (list.find((person) => person.id === current.id) ?? null) : null));
      })
      .catch((thrown: Error) => {
        if (people === null) setPeopleError(thrown.message);
        else setRefreshError(`could not refresh: ${thrown.message}`);
      });
  };

  useEffect(() => {
    fetchPeople()
      .then(setPeople)
      .catch((thrown: Error) => setPeopleError(thrown.message));
  }, []);

  useEffect(() => {
    if (!selected) return;
    fetchPerson(selected.id)
      .then((loaded) => {
        setProfile(loaded);
        setName(loaded.name);
        setEmail(loaded.email);
        setDirty(false);
        setServerErrors({});
        setStatus('');
      })
      .catch((thrown: Error) => setProfileError(thrown.message));
  }, [selected]);

  const pick = (person: Person) => {
    setProfile(null);
    setProfileError(null);
    setSelected(person);
  };

  const nameError = serverErrors.name ?? (name.trim() === '' ? 'name is required' : undefined);
  const emailError =
    serverErrors.email ??
    (email.trim() === '' ? 'email is required' : EMAIL.test(email) ? undefined : 'email is not valid');

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    setStatus('saving');
    try {
      const result = await savePerson(selected.id, name, email);
      if (result.ok) {
        setDirty(false);
        setStatus('saved');
        loadPeople();
      } else {
        setServerErrors(result.errors);
        setStatus('please fix the marked fields');
      }
      setSaving(false);
    } catch (thrown) {
      setStatus(`could not save: ${(thrown as Error).message}`);
    }
  };

  const edit = (setField: (value: string) => void, value: string) => {
    setField(value);
    setDirty(true);
    setServerErrors({});
    setStatus('');
  };

  const reset = () => {
    if (!profile) return;
    setName(profile.name);
    setEmail(profile.email);
    setDirty(false);
    setServerErrors({});
    setStatus('');
  };

  return (
    <main>
      <section data-testid="people">
        <button data-testid="refresh" onClick={loadPeople}>
          refresh
        </button>
        {peopleError !== null ? (
          <p>
            people error: {peopleError}{' '}
            <button
              data-testid="retry-people"
              onClick={() => {
                setPeopleError(null);
                loadPeople();
              }}
            >
              retry
            </button>
          </p>
        ) : people === null ? (
          <p>loading people</p>
        ) : (
          <ul>
            {people.map((person) => (
              <li
                key={person.id}
                data-testid="person"
                aria-current={person.id === selected?.id ? 'true' : undefined}
                onClick={() => pick(person)}
              >
                {person.name}
              </li>
            ))}
          </ul>
        )}
        {refreshError && <p>{refreshError}</p>}
      </section>
      <section data-testid="profile">
        {!selected ? (
          <p>pick a person</p>
        ) : profileError !== null ? (
          <p>
            profile error: {profileError}{' '}
            <button
              data-testid="retry-profile"
              onClick={() => {
                setProfileError(null);
                setSelected({ ...selected });
              }}
            >
              retry
            </button>
          </p>
        ) : !profile ? (
          <p>loading profile</p>
        ) : (
          <div>
            <input data-testid="name" value={name} disabled={saving} onChange={(e) => edit(setName, e.target.value)} />
            <p data-testid="name-message">{nameError}</p>
            <input
              data-testid="email"
              value={email}
              disabled={saving}
              onChange={(e) => edit(setEmail, e.target.value)}
            />
            <p data-testid="email-message">{emailError}</p>
            <p data-testid="changes">{dirty ? 'unsaved changes' : 'no unsaved changes'}</p>
            <button data-testid="save" disabled={saving || !dirty || !!nameError || !!emailError} onClick={save}>
              Save
            </button>
            <button data-testid="reset" disabled={saving} onClick={reset}>
              Reset
            </button>
            <p data-testid="status">{status}</p>
          </div>
        )}
      </section>
    </main>
  );
}
