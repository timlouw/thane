import { createSignal, For, onSettled, Show } from 'solid-js';
import { fetchPeople, fetchPerson, savePerson } from './api.js';
import type { FieldErrors, Person, Profile } from './api.js';

type Field = 'name' | 'email';
type Values = { name: string; email: string };
type Form = {
  name: string;
  email: string;
  /** the profile as last loaded or saved */
  saved: Values;
  /** the server's messages for fields not edited since it refused them */
  server: FieldErrors;
  saving: boolean;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const formOf = (person: Profile): Form => ({
  name: person.name,
  email: person.email,
  saved: { name: person.name, email: person.email },
  server: {},
  saving: false,
});

const checks: Record<Field, (value: string) => string> = {
  name: (value) => (value.trim() ? '' : 'name is required'),
  email: (value) => {
    if (!value.trim()) return 'email is required';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : 'email is not valid';
  },
};

const fieldMessage = (form: Form, field: Field) => form.server[field] ?? checks[field](form[field]);
const changed = (form: Form) => form.name !== form.saved.name || form.email !== form.saved.email;
const canSave = (form: Form) =>
  !form.saving && changed(form) && !fieldMessage(form, 'name') && !fieldMessage(form, 'email');

export default function App() {
  const [people, setPeople] = createSignal<Person[]>();
  const [listError, setListError] = createSignal<string>();
  const [picked, setPicked] = createSignal<number>();
  const [form, setForm] = createSignal<Form>();
  const [profileError, setProfileError] = createSignal<string>();
  const [status, setStatus] = createSignal('');

  // Requests for the list are numbered, so that an older answer never replaces a newer one.
  let listAsked = 0;
  let listShown = 0;
  // Changes each time a profile is asked for: answers for an earlier form are ignored.
  let session = 0;

  function loadPeople() {
    const request = ++listAsked;
    setListError(undefined);
    fetchPeople().then(
      (list) => {
        if (request < listShown) return;
        listShown = request;
        setPeople(list);
      },
      (error: unknown) => {
        if (request === listAsked) setListError(messageOf(error));
      },
    );
  }

  function loadProfile(id: number) {
    const current = ++session;
    setForm(undefined);
    setProfileError(undefined);
    setStatus('');
    fetchPerson(id).then(
      (person) => {
        if (current === session) setForm(formOf(person));
      },
      (error: unknown) => {
        if (current === session) setProfileError(messageOf(error));
      },
    );
  }

  function pick(id: number) {
    // Picking the person already picked keeps what was typed.
    if (id === picked()) return;
    setPicked(id);
    loadProfile(id);
  }

  function retryProfile() {
    const id = picked();
    if (id !== undefined) loadProfile(id);
  }

  function edit(field: Field, value: string) {
    setForm((f) => f && { ...f, [field]: value, server: { ...f.server, [field]: undefined } });
    setStatus('');
  }

  function reset() {
    setForm((f) => f && { ...f, ...f.saved, server: {} });
    setStatus('');
  }

  function save() {
    const id = picked();
    const sent = form();
    if (id === undefined || !sent || !canSave(sent)) return;
    const current = session;
    setForm({ ...sent, saving: true });
    setStatus('saving');
    savePerson(id, sent.name, sent.email).then(
      (result) => {
        if (result.ok) loadPeople();
        if (current !== session) return;
        if (result.ok) {
          setForm(formOf(result.person));
          setStatus('saved');
        } else {
          setForm({ ...sent, server: result.errors, saving: false });
          setStatus('please fix the marked fields');
        }
      },
      (error: unknown) => {
        if (current !== session) return;
        setForm({ ...sent, saving: false });
        setStatus(`could not save: ${messageOf(error)}`);
      },
    );
  }

  onSettled(() => {
    loadPeople();
  });

  return (
    <main>
      <section data-testid="people">
        <Show
          when={people()}
          fallback={
            <Show when={listError() !== undefined} fallback={<p>loading people</p>}>
              <p>people error: {listError()}</p>
              <button type="button" data-testid="retry-people" onClick={loadPeople}>
                Retry
              </button>
            </Show>
          }
        >
          {(list) => (
            <>
              <ul>
                <For each={list()} keyed={(person) => person.id}>
                  {(person) => (
                    <li>
                      <button
                        type="button"
                        data-testid="person"
                        aria-current={picked() === person().id ? 'true' : undefined}
                        onClick={() => pick(person().id)}
                      >
                        {person().name}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <button type="button" data-testid="refresh" onClick={loadPeople}>
                Refresh
              </button>
              <Show when={listError() !== undefined}>
                <p>could not refresh: {listError()}</p>
              </Show>
            </>
          )}
        </Show>
      </section>

      <section data-testid="profile">
        <Show when={picked() !== undefined} fallback={<p>pick a person</p>}>
          <Show
            when={form()}
            fallback={
              <Show when={profileError() !== undefined} fallback={<p>loading profile</p>}>
                <p>profile error: {profileError()}</p>
                <button type="button" data-testid="retry-profile" onClick={retryProfile}>
                  Retry
                </button>
              </Show>
            }
          >
            {(f) => (
              <form
                novalidate
                onSubmit={(event) => {
                  event.preventDefault();
                  save();
                }}
              >
                <label>
                  Name
                  <input
                    type="text"
                    data-testid="name"
                    value={f().name}
                    disabled={f().saving}
                    onInput={(event) => edit('name', event.currentTarget.value)}
                  />
                </label>
                <p data-testid="name-message">{fieldMessage(f(), 'name')}</p>
                <label>
                  Email
                  <input
                    type="text"
                    inputmode="email"
                    data-testid="email"
                    value={f().email}
                    disabled={f().saving}
                    onInput={(event) => edit('email', event.currentTarget.value)}
                  />
                </label>
                <p data-testid="email-message">{fieldMessage(f(), 'email')}</p>
                <p data-testid="changes">{changed(f()) ? 'unsaved changes' : 'no unsaved changes'}</p>
                <button type="submit" data-testid="save" disabled={!canSave(f())}>
                  Save
                </button>
                <button type="button" data-testid="reset" disabled={f().saving} onClick={reset}>
                  Reset
                </button>
              </form>
            )}
          </Show>
        </Show>
      </section>

      <p data-testid="status" role="status">
        {status()}
      </p>
    </main>
  );
}
