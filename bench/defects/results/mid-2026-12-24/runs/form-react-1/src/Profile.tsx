import { useEffect, useRef, useState } from 'react';
import { fetchPerson, savePerson, type FieldErrors, type Profile as Person } from './api.js';

type Load = { person: Person } | { error: string } | null;

/** One pick of one person: the parent keys it by id, so answers for an earlier pick go nowhere. */
export function Profile({ id, onSaved }: { id: number; onSaved: () => void }) {
  const [load, setLoad] = useState<Load>(null);
  const asked = useRef(false);

  function request() {
    fetchPerson(id).then(
      (person) => setLoad({ person }),
      (error: Error) => setLoad({ error: error.message }),
    );
  }

  // Once, although StrictMode runs effects twice.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    request();
  });

  if (load === null) return <p>loading profile</p>;
  if ('error' in load) {
    return (
      <>
        <p>profile error: {load.error}</p>
        <button
          type="button"
          data-testid="retry-profile"
          onClick={() => {
            setLoad(null);
            request();
          }}
        >
          Retry
        </button>
      </>
    );
  }
  return <Form loaded={load.person} onSaved={onSaved} />;
}

const nameProblem = (name: string) => (name.trim() === '' ? 'name is required' : '');

function emailProblem(email: string) {
  if (email.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'email is not valid';
}

function Form({ loaded, onSaved }: { loaded: Person; onSaved: () => void }) {
  const [saved, setSaved] = useState(loaded);
  const [name, setName] = useState(loaded.name);
  const [email, setEmail] = useState(loaded.email);
  const [refused, setRefused] = useState<FieldErrors>({});
  const [status, setStatus] = useState('');

  const saving = status === 'saving';
  const nameMessage = refused.name ?? nameProblem(name);
  const emailMessage = refused.email ?? emailProblem(email);
  const changed = name !== saved.name || email !== saved.email;
  const canSave = !nameMessage && !emailMessage && changed && !saving;

  function edit(field: 'name' | 'email', value: string) {
    (field === 'name' ? setName : setEmail)(value);
    setRefused((old) => ({ ...old, [field]: undefined }));
    setStatus('');
  }

  function show(person: Person) {
    setName(person.name);
    setEmail(person.email);
    setRefused({});
  }

  function save() {
    setStatus('saving');
    savePerson(saved.id, name, email).then(
      (result) => {
        if (result.ok) {
          setSaved(result.person);
          show(result.person);
          setStatus('saved');
          onSaved();
        } else {
          setRefused(result.errors);
          setStatus('please fix the marked fields');
        }
      },
      (error: Error) => setStatus(`could not save: ${error.message}`),
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) save();
      }}
    >
      <label>
        Name
        <input
          data-testid="name"
          type="text"
          value={name}
          disabled={saving}
          onChange={(event) => edit('name', event.target.value)}
        />
      </label>
      <p data-testid="name-message">{nameMessage}</p>
      <label>
        Email
        <input
          data-testid="email"
          type="text"
          inputMode="email"
          value={email}
          disabled={saving}
          onChange={(event) => edit('email', event.target.value)}
        />
      </label>
      <p data-testid="email-message">{emailMessage}</p>
      <p data-testid="changes">{changed ? 'unsaved changes' : 'no unsaved changes'}</p>
      <button type="submit" data-testid="save" disabled={!canSave}>
        Save
      </button>
      <button
        type="button"
        data-testid="reset"
        disabled={saving}
        onClick={() => {
          show(saved);
          setStatus('');
        }}
      >
        Reset
      </button>
      <p data-testid="status">{status}</p>
    </form>
  );
}
