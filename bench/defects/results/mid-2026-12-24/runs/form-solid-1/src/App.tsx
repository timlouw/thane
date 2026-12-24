import { createSignal, For, onSettled, Show } from 'solid-js';
import { fetchPeople, fetchPerson, savePerson } from './api.js';
import type { FieldErrors, Person, Profile } from './api.js';

type Field = 'name' | 'email';

/** The form of the person picked: what is typed, and what it is compared with. */
type Form = {
  saved: Profile;
  name: string;
  email: string;
  server: FieldErrors;
  saving: boolean;
  status: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const check: Record<Field, (value: string) => string> = {
  name: (value) => (value.trim() === '' ? 'name is required' : ''),
  email: (value) => {
    if (value.trim() === '') return 'email is required';
    return EMAIL.test(value) ? '' : 'email is not valid';
  },
};

const messageOf = (form: Form, field: Field): string => form.server[field] ?? check[field](form[field]);

const isChanged = (form: Form): boolean => form.name !== form.saved.name || form.email !== form.saved.email;

const canSave = (form: Form): boolean =>
  !form.saving && isChanged(form) && !messageOf(form, 'name') && !messageOf(form, 'email');

const fresh = (person: Profile, status = ''): Form => ({
  saved: person,
  name: person.name,
  email: person.email,
  server: {},
  saving: false,
  status,
});

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export default function App() {
  const [people, setPeople] = createSignal<Person[] | null>(null);
  const [listError, setListError] = createSignal<string | null>(null);
  const [picked, setPicked] = createSignal<number | null>(null);
  const [profileError, setProfileError] = createSignal<string | null>(null);
  const [form, setForm] = createSignal<Form | null>(null);

  // Only the answer to the newest request of the list counts.
  let listRequest = 0;
  // Goes up with every pick: an answer for an earlier one no longer touches the form.
  let visit = 0;

  async function loadPeople() {
    const request = ++listRequest;
    setListError(null);
    try {
      const answer = await fetchPeople();
      if (request === listRequest) setPeople(answer);
    } catch (error) {
      if (request === listRequest) setListError(errorText(error));
    }
  }

  async function loadProfile(id: number) {
    const mine = ++visit;
    setPicked(id);
    setProfileError(null);
    setForm(null);
    try {
      const person = await fetchPerson(id);
      if (mine === visit) setForm(fresh(person));
    } catch (error) {
      if (mine === visit) setProfileError(errorText(error));
    }
  }

  function pick(id: number) {
    // Picking the person already picked keeps what is typed.
    if (id !== picked()) void loadProfile(id);
  }

  function retryProfile() {
    const id = picked();
    if (id !== null) void loadProfile(id);
  }

  function update(change: (form: Form) => Form) {
    setForm((current) => current && change(current));
  }

  function edit(field: Field, value: string) {
    update((f) => ({ ...f, [field]: value, server: { ...f.server, [field]: undefined }, status: '' }));
  }

  function reset() {
    update((f) => fresh(f.saved));
  }

  async function save() {
    const current = form();
    if (!current || !canSave(current)) return;
    const mine = visit;
    update((f) => ({ ...f, saving: true, status: 'saving' }));
    try {
      const result = await savePerson(current.saved.id, current.name, current.email);
      if (result.ok) void loadPeople();
      if (mine !== visit) return;
      if (result.ok) setForm(fresh(result.person, 'saved'));
      else update((f) => ({ ...f, server: result.errors, saving: false, status: 'please fix the marked fields' }));
    } catch (error) {
      if (mine === visit) update((f) => ({ ...f, saving: false, status: `could not save: ${errorText(error)}` }));
    }
  }

  onSettled(() => {
    void loadPeople();
  });

  return (
    <main>
      <section data-testid="people">
        <Show
          when={people()}
          fallback={
            <Show when={listError() !== null} fallback={<p>loading people</p>}>
              <p>{`people error: ${listError()}`}</p>
              <button type="button" data-testid="retry-people" onClick={() => void loadPeople()}>
                Retry
              </button>
            </Show>
          }
        >
          {(list) => (
            <>
              <button type="button" data-testid="refresh" onClick={() => void loadPeople()}>
                Refresh
              </button>
              <Show when={listError() !== null}>
                <p>{`could not refresh: ${listError()}`}</p>
              </Show>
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
            </>
          )}
        </Show>
      </section>

      <section data-testid="profile">
        <Show when={picked() !== null} fallback={<p>pick a person</p>}>
          <Show
            when={form()}
            fallback={
              <Show when={profileError() !== null} fallback={<p>loading profile</p>}>
                <p>{`profile error: ${profileError()}`}</p>
                <button type="button" data-testid="retry-profile" onClick={retryProfile}>
                  Retry
                </button>
              </Show>
            }
          >
            {(f) => (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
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
                <p data-testid="name-message">{messageOf(f(), 'name')}</p>
                <label>
                  Email
                  <input
                    type="text"
                    data-testid="email"
                    value={f().email}
                    disabled={f().saving}
                    onInput={(event) => edit('email', event.currentTarget.value)}
                  />
                </label>
                <p data-testid="email-message">{messageOf(f(), 'email')}</p>
                <p data-testid="changes">{isChanged(f()) ? 'unsaved changes' : 'no unsaved changes'}</p>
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
        <p data-testid="status">{form()?.status}</p>
      </section>
    </main>
  );
}
