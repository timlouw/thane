import { For, Show, createSignal, onSettled } from 'solid-js';
import { fetchPeople, fetchPerson, savePerson } from './api.js';
import type { FieldErrors, Person, Profile } from './api.js';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const checkName = (name: string) => (name.trim() === '' ? 'name is required' : '');

const checkEmail = (email: string) => {
  if (email.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'email is not valid';
};

export default function App() {
  // The list of people
  const [people, setPeople] = createSignal<Person[] | null>(null);
  const [peopleError, setPeopleError] = createSignal<string | null>(null);
  const [refreshError, setRefreshError] = createSignal<string | null>(null);
  let listAsked = 0;
  let listShown = 0;

  function loadPeople() {
    const asked = ++listAsked;
    setPeopleError(null);
    setRefreshError(null);
    fetchPeople().then(
      (list) => {
        // an answer older than the one on the page is dropped
        if (asked < listShown) return;
        listShown = asked;
        setPeople(list);
        setPeopleError(null);
      },
      (error: unknown) => {
        if (asked !== listAsked) return;
        // which of the two shows depends on whether there are rows
        setPeopleError(messageOf(error));
        setRefreshError(messageOf(error));
      },
    );
  }

  // The profile of the person picked
  const [picked, setPicked] = createSignal<number | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [saved, setSaved] = createSignal<Profile | null>(null);
  const [name, setName] = createSignal('');
  const [email, setEmail] = createSignal('');
  const [serverErrors, setServerErrors] = createSignal<FieldErrors>({});
  const [status, setStatus] = createSignal('');
  /** a save of the form shown is in the air */
  const [formSaving, setFormSaving] = createSignal(false);
  /** the people whose profile has a save in the air */
  const [savingIds, setSavingIds] = createSignal<readonly number[]>([]);
  /** changes with every load of a form, so that late answers can tell theirs is gone */
  let form = 0;

  const nameMessage = () => serverErrors().name ?? checkName(name());
  const emailMessage = () => serverErrors().email ?? checkEmail(email());
  const changed = () => {
    const profile = saved();
    return profile !== null && (name() !== profile.name || email() !== profile.email);
  };
  const canSave = () => {
    const id = picked();
    return id !== null && changed() && !nameMessage() && !emailMessage() && !savingIds().includes(id);
  };

  function show(profile: Profile) {
    setSaved(profile);
    setName(profile.name);
    setEmail(profile.email);
  }

  function load(id: number) {
    const mine = ++form;
    setPicked(id);
    setLoadError(null);
    setSaved(null);
    setServerErrors({});
    setStatus('');
    setFormSaving(false);
    fetchPerson(id).then(
      (profile) => {
        if (mine === form) show(profile);
      },
      (error: unknown) => {
        if (mine === form) setLoadError(messageOf(error));
      },
    );
  }

  function pick(id: number) {
    if (id !== picked()) load(id);
  }

  function retryProfile() {
    const id = picked();
    if (id !== null) load(id);
  }

  function edit(field: keyof FieldErrors, value: string) {
    (field === 'name' ? setName : setEmail)(value);
    setServerErrors((errors) => ({ ...errors, [field]: undefined }));
    setStatus('');
  }

  function reset() {
    const profile = saved();
    if (profile === null) return;
    show(profile);
    setServerErrors({});
    setStatus('');
  }

  function save() {
    const id = picked();
    if (id === null || !canSave()) return;
    const mine = form;
    setSavingIds((ids) => [...ids, id]);
    setFormSaving(true);
    setStatus('saving');
    const done = () => {
      setSavingIds((ids) => ids.filter((other) => other !== id));
      if (mine === form) setFormSaving(false);
    };
    savePerson(id, name(), email()).then(
      (result) => {
        done();
        if (result.ok) loadPeople();
        if (mine !== form) return;
        if (result.ok) {
          show(result.person);
          setServerErrors({});
          setStatus('saved');
        } else {
          setServerErrors(result.errors);
          setStatus('please fix the marked fields');
        }
      },
      (error: unknown) => {
        done();
        if (mine === form) setStatus(`could not save: ${messageOf(error)}`);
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
            <Show when={peopleError() !== null} fallback={<p>loading people</p>}>
              <p>people error: {peopleError()}</p>
              <button type="button" data-testid="retry-people" onClick={loadPeople}>
                Retry
              </button>
            </Show>
          }
        >
          {(list) => (
            <>
              <button type="button" data-testid="refresh" onClick={loadPeople}>
                Refresh
              </button>
              <Show when={refreshError() !== null}>
                <p>could not refresh: {refreshError()}</p>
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
            when={saved() !== null}
            fallback={
              <Show when={loadError() !== null} fallback={<p>loading profile</p>}>
                <p>profile error: {loadError()}</p>
                <button type="button" data-testid="retry-profile" onClick={retryProfile}>
                  Retry
                </button>
              </Show>
            }
          >
            <label>
              Name
              <input
                type="text"
                data-testid="name"
                value={name()}
                disabled={formSaving()}
                onInput={(e) => edit('name', e.currentTarget.value)}
              />
            </label>
            <p data-testid="name-message">{nameMessage()}</p>
            <label>
              Email
              <input
                type="text"
                data-testid="email"
                value={email()}
                disabled={formSaving()}
                onInput={(e) => edit('email', e.currentTarget.value)}
              />
            </label>
            <p data-testid="email-message">{emailMessage()}</p>
            <p data-testid="changes">{changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
            <button type="button" data-testid="save" disabled={!canSave()} onClick={save}>
              Save
            </button>
            <button type="button" data-testid="reset" disabled={formSaving()} onClick={reset}>
              Reset
            </button>
          </Show>
        </Show>
      </section>

      <p data-testid="status">{status()}</p>
    </main>
  );
}
