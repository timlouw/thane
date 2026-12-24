import { useEffect, useRef, useState } from 'react';
import { savePerson, type FieldErrors, type Profile } from './api.js';

type Field = 'name' | 'email';
type Values = Record<Field, string>;

const checks: Record<Field, (value: string) => string> = {
  name: (value) => (value.trim() === '' ? 'name is required' : ''),
  email: (value) => {
    if (value.trim() === '') return 'email is required';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : 'email is not valid';
  },
};

export function ProfileForm({ initial, onSaved }: { initial: Profile; onSaved: () => void }) {
  const [saved, setSaved] = useState<Values>(initial);
  const [values, setValues] = useState<Values>(initial);
  const [refused, setRefused] = useState<FieldErrors>({});
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  // False once another person is picked. A save that answers later still refreshes the list.
  const shown = useRef(true);

  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const messages: Values = {
    name: refused.name ?? checks.name(values.name),
    email: refused.email ?? checks.email(values.email),
  };
  const changed = values.name !== saved.name || values.email !== saved.email;
  const canSave = !saving && changed && !messages.name && !messages.email;

  const edit = (field: Field, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setRefused((r) => ({ ...r, [field]: undefined }));
    setStatus('');
  };

  const reset = () => {
    setValues(saved);
    setRefused({});
    setStatus('');
  };

  const save = () => {
    setSaving(true);
    setStatus('saving');
    savePerson(initial.id, values.name, values.email).then(
      (result) => {
        if (result.ok) onSaved();
        if (!shown.current) return;
        setSaving(false);
        if (result.ok) {
          setSaved(result.person);
          setValues(result.person);
          setRefused({});
          setStatus('saved');
        } else {
          setRefused(result.errors);
          setStatus('please fix the marked fields');
        }
      },
      (error: Error) => {
        if (!shown.current) return;
        setSaving(false);
        setStatus(`could not save: ${error.message}`);
      },
    );
  };

  const field = (name: Field) => (
    <div>
      <label>
        {name}{' '}
        <input
          type="text"
          data-testid={name}
          value={values[name]}
          disabled={saving}
          onChange={(event) => edit(name, event.target.value)}
        />
      </label>
      <p data-testid={`${name}-message`}>{messages[name]}</p>
    </div>
  );

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) save();
      }}
    >
      {field('name')}
      {field('email')}
      <p data-testid="changes">{changed ? 'unsaved changes' : 'no unsaved changes'}</p>
      <button type="submit" data-testid="save" disabled={!canSave}>
        Save
      </button>
      <button type="button" data-testid="reset" disabled={saving} onClick={reset}>
        Reset
      </button>
      <p data-testid="status">{status}</p>
    </form>
  );
}
