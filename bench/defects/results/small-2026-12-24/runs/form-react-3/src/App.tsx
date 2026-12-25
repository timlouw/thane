import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPeople, fetchPerson, savePerson } from './api.js';
import type { FieldErrors, Person, Profile } from './api.js';

type Field = 'name' | 'email';

type Form = {
  /** the profile as last loaded or saved */
  base: { name: string; email: string };
  name: string;
  email: string;
  serverErrors: FieldErrors;
  saving: boolean;
  status: string;
};

/** the person picked; `session` changes on every pick, so answers for an earlier pick can be recognised */
type Picked = {
  id: number;
  session: number;
  phase: 'loading' | 'error' | 'ready';
  error: string | null;
  form: Form | null;
};

type PeopleState = {
  /** null until the first list has arrived */
  list: Person[] | null;
  loading: boolean;
  /** the first load failed */
  error: string | null;
  /** a refresh after a list was shown failed */
  refreshError: string | null;
};

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function problemOf(field: Field, value: string): string | undefined {
  if (value.trim() === '') return field === 'name' ? 'name is required' : 'email is required';
  if (field === 'name') return undefined;
  return /^[^ @]+@[^ @]+\.[^ @]+$/.test(value) ? undefined : 'email is not valid';
}

function messageAt(form: Form, field: Field): string | undefined {
  return form.serverErrors[field] || problemOf(field, form[field]);
}

const isChanged = (form: Form) => form.name !== form.base.name || form.email !== form.base.email;

export default function App() {
  const [people, setPeople] = useState<PeopleState>({ list: null, loading: true, error: null, refreshError: null });
  const [picked, setPicked] = useState<Picked | null>(null);
  const requests = useRef(0);
  const sessions = useRef(0);
  const booted = useRef(false);

  const loadPeople = useCallback(() => {
    const req = ++requests.current;
    setPeople((p) => ({ ...p, loading: true, error: null, refreshError: null }));
    fetchPeople().then(
      (list) => {
        if (req === requests.current) setPeople({ list, loading: false, error: null, refreshError: null });
      },
      (e: unknown) => {
        if (req !== requests.current) return;
        setPeople((p) =>
          p.list === null
            ? { ...p, loading: false, error: messageOf(e) }
            : { ...p, loading: false, refreshError: messageOf(e) },
        );
      },
    );
  }, []);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    loadPeople();
  }, [loadPeople]);

  function load(id: number, session: number) {
    fetchPerson(id).then(
      (p: Profile) =>
        setPicked((cur) =>
          cur && cur.session === session
            ? {
                ...cur,
                phase: 'ready',
                error: null,
                form: {
                  base: { name: p.name, email: p.email },
                  name: p.name,
                  email: p.email,
                  serverErrors: {},
                  saving: false,
                  status: '',
                },
              }
            : cur,
        ),
      (e: unknown) =>
        setPicked((cur) => (cur && cur.session === session ? { ...cur, phase: 'error', error: messageOf(e) } : cur)),
    );
  }

  function pick(id: number) {
    const session = ++sessions.current;
    setPicked({ id, session, phase: 'loading', error: null, form: null });
    load(id, session);
  }

  function retryProfile() {
    if (!picked) return;
    setPicked({ ...picked, phase: 'loading', error: null });
    load(picked.id, picked.session);
  }

  function edit(update: (f: Form) => Form) {
    setPicked((cur) => (cur && cur.form && !cur.form.saving ? { ...cur, form: update(cur.form) } : cur));
  }

  function save(current: Picked, form: Form) {
    const { id, session } = current;
    const { name, email } = form;
    const onThisPick = (cur: Picked | null): cur is Picked => cur !== null && cur.session === session && cur.form !== null;
    setPicked((cur) =>
      onThisPick(cur) ? { ...cur, form: { ...cur.form!, saving: true, status: 'saving' } } : cur,
    );
    savePerson(id, name, email).then(
      (res) => {
        if (res.ok) {
          loadPeople();
          setPicked((cur) =>
            onThisPick(cur)
              ? {
                  ...cur,
                  form: {
                    ...cur.form!,
                    base: { name: res.person.name, email: res.person.email },
                    name: res.person.name,
                    email: res.person.email,
                    serverErrors: {},
                    saving: false,
                    status: 'saved',
                  },
                }
              : cur,
          );
        } else {
          setPicked((cur) =>
            onThisPick(cur)
              ? {
                  ...cur,
                  form: {
                    ...cur.form!,
                    serverErrors: res.errors,
                    saving: false,
                    status: 'please fix the marked fields',
                  },
                }
              : cur,
          );
        }
      },
      (e: unknown) =>
        setPicked((cur) =>
          onThisPick(cur)
            ? { ...cur, form: { ...cur.form!, saving: false, status: `could not save: ${messageOf(e)}` } }
            : cur,
        ),
    );
  }

  const form = picked?.form ?? null;
  const nameMessage = form ? messageAt(form, 'name') : undefined;
  const emailMessage = form ? messageAt(form, 'email') : undefined;
  const changed = form ? isChanged(form) : false;
  const saveEnabled = !!form && !form.saving && changed && !nameMessage && !emailMessage;

  return (
    <main>
      <section data-testid="people">
        {people.list === null && people.error !== null && (
          <div>
            <p>{`people error: ${people.error}`}</p>
            <button data-testid="retry-people" onClick={() => loadPeople()}>
              retry
            </button>
          </div>
        )}
        {people.list === null && people.error === null && <p>loading people</p>}
        <ul>
          {(people.list ?? []).map((person) => (
            <li key={person.id}>
              <button
                data-testid="person"
                aria-current={picked?.id === person.id ? 'true' : undefined}
                onClick={() => pick(person.id)}
              >
                {person.name}
              </button>
            </li>
          ))}
        </ul>
        {people.refreshError !== null && <p>{`could not refresh: ${people.refreshError}`}</p>}
        <button data-testid="refresh" onClick={() => loadPeople()}>
          refresh
        </button>
      </section>

      <section data-testid="profile">
        {picked === null && <p>pick a person</p>}
        {picked?.phase === 'loading' && <p>loading profile</p>}
        {picked?.phase === 'error' && (
          <div>
            <p>{`profile error: ${picked.error}`}</p>
            <button data-testid="retry-profile" onClick={retryProfile}>
              retry
            </button>
          </div>
        )}
        {picked && form && (
          <div>
            <label>
              Name
              <input
                data-testid="name"
                value={form.name}
                disabled={form.saving}
                onChange={(e) => {
                  const value = e.target.value;
                  edit((f) => ({ ...f, name: value, serverErrors: { ...f.serverErrors, name: undefined }, status: '' }));
                }}
              />
            </label>
            <span data-testid="name-message">{nameMessage ?? ''}</span>
            <label>
              Email
              <input
                data-testid="email"
                value={form.email}
                disabled={form.saving}
                onChange={(e) => {
                  const value = e.target.value;
                  edit((f) => ({ ...f, email: value, serverErrors: { ...f.serverErrors, email: undefined }, status: '' }));
                }}
              />
            </label>
            <span data-testid="email-message">{emailMessage ?? ''}</span>
            <p data-testid="changes">{changed ? 'unsaved changes' : 'no unsaved changes'}</p>
            <button data-testid="save" disabled={!saveEnabled} onClick={() => save(picked, form)}>
              save
            </button>
            <button
              data-testid="reset"
              disabled={form.saving}
              onClick={() =>
                edit((f) => ({
                  ...f,
                  name: f.base.name,
                  email: f.base.email,
                  serverErrors: {},
                  status: '',
                }))
              }
            >
              reset
            </button>
          </div>
        )}
        <p data-testid="status">{form ? form.status : ''}</p>
      </section>
    </main>
  );
}
