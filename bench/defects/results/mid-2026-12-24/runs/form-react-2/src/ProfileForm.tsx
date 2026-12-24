import { useState } from 'react';
import { savePerson, type FieldErrors, type Profile } from './api.js';

type Status = '' | 'saving' | 'saved' | 'please fix the marked fields' | `could not save: ${string}`;

const checkName = (name: string) => (name.trim() === '' ? 'name is required' : undefined);

function checkEmail(email: string) {
  if (email.trim() === '') return 'email is required';
  return /^[^ @]+@[^ @]+\.[^ @]+$/.test(email) ? undefined : 'email is not valid';
}

/** The form of one loaded profile. It is remounted for each pick, so a save made before changes nothing here. */
export function ProfileForm({ loaded, onTaken }: { loaded: Profile; onTaken: () => void }) {
  const [saved, setSaved] = useState(loaded);
  const [name, setName] = useState(loaded.name);
  const [email, setEmail] = useState(loaded.email);
  const [refused, setRefused] = useState<FieldErrors>({});
  const [status, setStatus] = useState<Status>('');

  const saving = status === 'saving';
  const nameMessage = refused.name ?? checkName(name);
  const emailMessage = refused.email ?? checkEmail(email);
  const changed = name !== saved.name || email !== saved.email;
  const canSave = !nameMessage && !emailMessage && changed && !saving;

  function edit(field: keyof FieldErrors, value: string) {
    (field === 'name' ? setName : setEmail)(value);
    setRefused((r) => ({ ...r, [field]: undefined }));
    setStatus('');
  }

  function fill(profile: Profile) {
    setName(profile.name);
    setEmail(profile.email);
    setRefused({});
  }

  function save() {
    setStatus('saving');
    savePerson(saved.id, name, email).then(
      (result) => {
        if (result.ok) {
          setSaved(result.person);
          fill(result.person);
          setStatus('saved');
          onTaken();
        } else {
          setRefused(result.errors);
          setStatus('please fix the marked fields');
        }
      },
      (error: Error) => setStatus(`could not save: ${error.message}`),
    );
  }

  return (
    <form onSubmit={(event) => event.preventDefault()} noValidate>
      <label>
        Name
        <input data-testid="name" value={name} disabled={saving} onChange={(e) => edit('name', e.target.value)} />
      </label>
      <div data-testid="name-message">{nameMessage}</div>
      <label>
        Email
        <input data-testid="email" value={email} disabled={saving} onChange={(e) => edit('email', e.target.value)} />
      </label>
      <div data-testid="email-message">{emailMessage}</div>
      <div data-testid="changes">{changed ? 'unsaved changes' : 'no unsaved changes'}</div>
      <button type="submit" data-testid="save" disabled={!canSave} onClick={save}>
        Save
      </button>
      <button
        type="button"
        data-testid="reset"
        disabled={saving}
        onClick={() => {
          fill(saved);
          setStatus('');
        }}
      >
        Reset
      </button>
      <div data-testid="status" role="status">
        {status}
      </div>
    </form>
  );
}
