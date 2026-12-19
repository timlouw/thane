// The reference profile form in React 19, no library. Each pick of a person is counted, and every answer that
// belongs to a pick (the profile, a save) is dropped when another pick has come since. The form keeps the profile
// as last loaded or saved (`base`) apart from what is typed (`fields`), and everything else is worked out from
// those two and the server's messages. The list is a state of its own: reading it never touches the form.
import { useCallback, useEffect, useRef, useState } from 'react';
import { type FieldErrors, type Person, type Profile, fetchPeople, fetchPerson, savePerson } from './api.js';

type Field = 'name' | 'email';
type Fields = Record<Field, string>;
type Form = {
  id: number;
  /** the profile as last loaded or saved */
  base: Fields;
  /** what the fields hold */
  fields: Fields;
  /** the server's messages, each until its field is edited */
  server: FieldErrors;
  saving: boolean;
  /** what the status reads when no save is in the air */
  status: string;
};
type Shown =
  | { state: 'none' }
  | { state: 'loading'; id: number }
  | { state: 'failed'; id: number; message: string }
  | { state: 'ready'; form: Form };
type List = { people: Person[] | null; first: 'loading' | 'failed' | 'done'; message: string; refreshError: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const check = (fields: Fields): FieldErrors => ({
  name: fields.name.trim() === '' ? 'name is required' : undefined,
  email: fields.email.trim() === '' ? 'email is required' : EMAIL.test(fields.email) ? undefined : 'email is not valid',
});
const fieldsOf = (profile: Profile): Fields => ({ name: profile.name, email: profile.email });
const formOf = (profile: Profile): Form => ({
  id: profile.id,
  base: fieldsOf(profile),
  fields: fieldsOf(profile),
  server: {},
  saving: false,
  status: '',
});

export default function App() {
  const [list, setList] = useState<List>({ people: null, first: 'loading', message: '', refreshError: '' });
  const [picked, setPicked] = useState<number | null>(null);
  const [shown, setShown] = useState<Shown>({ state: 'none' });
  /** the reads of the list asked, and the newest one answered */
  const reads = useRef(0);
  const answered = useRef(0);
  /** the picks made: an answer for an older one is dropped */
  const picks = useRef(0);

  const read = useCallback((): void => {
    const mine = ++reads.current;
    fetchPeople().then(
      (people) => {
        if (mine < answered.current) return;
        answered.current = mine;
        setList({ people, first: 'done', message: '', refreshError: '' });
      },
      (thrown: Error) => {
        if (mine < answered.current) return;
        setList((now) =>
          now.people === null
            ? { ...now, first: 'failed', message: thrown.message }
            : { ...now, refreshError: `could not refresh: ${thrown.message}` },
        );
      },
    );
  }, []);
  const readAgain = (): void => {
    setList((now) => ({ ...now, refreshError: '', first: now.people === null ? 'loading' : now.first }));
    read();
  };

  useEffect(() => {
    read();
  }, [read]);

  const pick = (id: number): void => {
    const mine = ++picks.current;
    setPicked(id);
    setShown({ state: 'loading', id });
    fetchPerson(id).then(
      (profile) => {
        if (mine === picks.current) setShown({ state: 'ready', form: formOf(profile) });
      },
      (thrown: Error) => {
        if (mine === picks.current) setShown({ state: 'failed', id, message: thrown.message });
      },
    );
  };

  /** changes the form of the pick `mine`, if it is still the one shown */
  const update = (mine: number, change: (form: Form) => Form): void => {
    if (mine !== picks.current) return;
    setShown((now) => (now.state === 'ready' ? { state: 'ready', form: change(now.form) } : now));
  };
  const edit = (field: Field, value: string): void =>
    update(picks.current, (form) => ({
      ...form,
      fields: { ...form.fields, [field]: value },
      server: { ...form.server, [field]: undefined },
      status: '',
    }));
  const reset = (): void => update(picks.current, (form) => ({ ...form, fields: form.base, server: {}, status: '' }));
  const save = (form: Form): void => {
    const mine = picks.current;
    update(mine, (now) => ({ ...now, saving: true, status: '' }));
    savePerson(form.id, form.fields.name, form.fields.email).then(
      (result) => {
        if (result.ok) {
          readAgain();
          const saved = fieldsOf(result.person);
          update(mine, (now) => ({ ...now, base: saved, fields: saved, server: {}, saving: false, status: 'saved' }));
        } else {
          update(mine, (now) => ({
            ...now,
            server: result.errors,
            saving: false,
            status: 'please fix the marked fields',
          }));
        }
      },
      (thrown: Error) =>
        update(mine, (now) => ({ ...now, saving: false, status: `could not save: ${thrown.message}` })),
    );
  };

  const formView = (form: Form) => {
    const own = check(form.fields);
    const messages: FieldErrors = { name: form.server.name ?? own.name, email: form.server.email ?? own.email };
    const unsaved = form.fields.name !== form.base.name || form.fields.email !== form.base.email;
    const canSave = !form.saving && unsaved && !messages.name && !messages.email;
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) save(form);
        }}
      >
        <label>
          Name{' '}
          <input
            data-testid="name"
            value={form.fields.name}
            disabled={form.saving}
            onChange={(event) => edit('name', event.target.value)}
          />
        </label>
        <p data-testid="name-message">{messages.name ?? ''}</p>
        <label>
          Email{' '}
          <input
            data-testid="email"
            value={form.fields.email}
            disabled={form.saving}
            onChange={(event) => edit('email', event.target.value)}
          />
        </label>
        <p data-testid="email-message">{messages.email ?? ''}</p>
        <p data-testid="changes">{unsaved ? 'unsaved changes' : 'no unsaved changes'}</p>
        <button data-testid="save" type="submit" disabled={!canSave}>
          Save
        </button>{' '}
        <button data-testid="reset" type="button" disabled={form.saving} onClick={reset}>
          Reset
        </button>
        <p data-testid="status">{form.saving ? 'saving' : form.status}</p>
      </form>
    );
  };

  return (
    <main>
      <section data-testid="people">
        <button data-testid="refresh" onClick={readAgain}>
          refresh
        </button>
        {list.first === 'loading' ? (
          <p>loading people</p>
        ) : list.first === 'failed' ? (
          <p>
            people error: {list.message}{' '}
            <button data-testid="retry-people" onClick={readAgain}>
              retry
            </button>
          </p>
        ) : (
          <ul>
            {(list.people ?? []).map((person) => (
              <li
                key={person.id}
                data-testid="person"
                aria-current={person.id === picked ? 'true' : undefined}
                onClick={() => pick(person.id)}
              >
                {person.name}
              </li>
            ))}
          </ul>
        )}
        {list.refreshError === '' ? null : <p>{list.refreshError}</p>}
      </section>
      <section data-testid="profile">
        {shown.state === 'none' ? (
          <p>pick a person</p>
        ) : shown.state === 'loading' ? (
          <p>loading profile</p>
        ) : shown.state === 'failed' ? (
          <p>
            profile error: {shown.message}{' '}
            <button data-testid="retry-profile" onClick={() => pick(shown.id)}>
              retry
            </button>
          </p>
        ) : (
          formView(shown.form)
        )}
      </section>
    </main>
  );
}
