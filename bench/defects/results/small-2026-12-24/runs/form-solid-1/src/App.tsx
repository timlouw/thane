import { createSignal, For, onSettled, Show } from 'solid-js';
import { fetchPeople, fetchPerson, savePerson } from './api.js';
import type { FieldErrors, Person, Profile } from './api.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function App() {
  // The list of people. `rows` is null until the first answer arrives.
  const [rows, setRows] = createSignal<Person[] | null>(null);
  const [listError, setListError] = createSignal<string | null>(null);

  // The profile on show. `baseline` is the profile as last loaded or saved; null while loading.
  const [picked, setPicked] = createSignal<number | null>(null);
  const [baseline, setBaseline] = createSignal<Profile | null>(null);
  const [profileError, setProfileError] = createSignal<string | null>(null);
  const [name, setName] = createSignal('');
  const [email, setEmail] = createSignal('');
  const [serverErrors, setServerErrors] = createSignal<FieldErrors>({});
  const [status, setStatus] = createSignal('');
  // Ids of the people whose profile has a save in the air.
  const [savingIds, setSavingIds] = createSignal<number[]>([]);

  // Plain counters, not signals: they only decide which answer is still wanted.
  let peopleAsk = 0;
  let session = 0; // bumped on every pick of a different person

  function askPeople() {
    const ask = ++peopleAsk;
    setListError(null);
    fetchPeople().then(
      (list) => {
        if (ask === peopleAsk) setRows(list);
      },
      (e: Error) => {
        if (ask === peopleAsk) setListError(e.message);
      },
    );
  }

  function askProfile(id: number, s: number) {
    setProfileError(null);
    fetchPerson(id).then(
      (p) => {
        if (s !== session) return;
        setBaseline(p);
        setName(p.name);
        setEmail(p.email);
      },
      (e: Error) => {
        if (s !== session) return;
        setProfileError(e.message);
      },
    );
  }

  function pick(id: number) {
    if (id === picked()) return;
    const s = ++session;
    setPicked(id);
    setBaseline(null);
    setProfileError(null);
    setName('');
    setEmail('');
    setServerErrors({});
    setStatus('');
    askProfile(id, s);
  }

  function retryProfile() {
    const id = picked();
    if (id !== null) askProfile(id, session);
  }

  function editName(value: string) {
    setName(value);
    setServerErrors((errs) => ({ ...errs, name: undefined }));
    setStatus('');
  }

  function editEmail(value: string) {
    setEmail(value);
    setServerErrors((errs) => ({ ...errs, email: undefined }));
    setStatus('');
  }

  function reset() {
    const b = baseline();
    if (b === null) return;
    setName(b.name);
    setEmail(b.email);
    setServerErrors({});
    setStatus('');
  }

  function save() {
    const id = picked();
    if (id === null || baseline() === null) return;
    const s = session;
    const n = name();
    const e = email();
    setSavingIds((ids) => [...ids, id]);
    setStatus('saving');
    savePerson(id, n, e).then(
      (res) => {
        setSavingIds((ids) => ids.filter((x) => x !== id));
        if (res.ok) {
          if (s === session) {
            setBaseline(res.person);
            setName(res.person.name);
            setEmail(res.person.email);
            setServerErrors({});
            setStatus('saved');
          }
          askPeople();
        } else if (s === session) {
          setServerErrors(res.errors);
          setStatus('please fix the marked fields');
        }
      },
      (err: Error) => {
        setSavingIds((ids) => ids.filter((x) => x !== id));
        if (s === session) setStatus(`could not save: ${err.message}`);
      },
    );
  }

  // Derived state, read in JSX.
  const isSaving = () => {
    const id = picked();
    return id !== null && savingIds().includes(id);
  };
  const nameMessage = (): string | undefined =>
    serverErrors().name ?? (name().trim() === '' ? 'name is required' : undefined);
  const emailMessage = (): string | undefined => {
    if (serverErrors().email !== undefined) return serverErrors().email;
    if (email().trim() === '') return 'email is required';
    return EMAIL.test(email()) ? undefined : 'email is not valid';
  };
  const changed = () => {
    const b = baseline();
    return b !== null && (name() !== b.name || email() !== b.email);
  };
  const canSave = () =>
    baseline() !== null &&
    !isSaving() &&
    changed() &&
    nameMessage() === undefined &&
    emailMessage() === undefined;
  const headline = () => {
    if (picked() === null) return 'pick a person';
    if (profileError() !== null) return `profile error: ${profileError()}`;
    if (baseline() === null) return 'loading profile';
    return '';
  };

  onSettled(() => {
    askPeople();
  });

  return (
    <main>
      <section data-testid="people">
        <Show
          when={rows() !== null}
          fallback={
            <Show when={listError() !== null} fallback={<p>loading people</p>}>
              <p>{`people error: ${listError()}`}</p>
              <button type="button" data-testid="retry-people" onClick={() => askPeople()}>
                retry
              </button>
            </Show>
          }
        >
          <Show when={listError() !== null}>
            <p>{`could not refresh: ${listError()}`}</p>
          </Show>
          <ul>
            <For each={rows() ?? []}>
              {(p) => (
                <li>
                  <button
                    type="button"
                    data-testid="person"
                    aria-current={picked() === p.id ? 'true' : undefined}
                    onClick={() => pick(p.id)}
                  >
                    {p.name}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <button type="button" data-testid="refresh" onClick={() => askPeople()}>
          refresh
        </button>
      </section>

      <section data-testid="profile">
        <p>{headline()}</p>
        <Show when={profileError() !== null}>
          <button type="button" data-testid="retry-profile" onClick={() => retryProfile()}>
            retry
          </button>
        </Show>
        <Show when={baseline() !== null}>
          <div>
            <label>
              name
              <input
                data-testid="name"
                value={name()}
                disabled={isSaving()}
                onInput={(e) => editName(e.currentTarget.value)}
              />
            </label>
            <span data-testid="name-message">{nameMessage() ?? ''}</span>
          </div>
          <div>
            <label>
              email
              <input
                data-testid="email"
                value={email()}
                disabled={isSaving()}
                onInput={(e) => editEmail(e.currentTarget.value)}
              />
            </label>
            <span data-testid="email-message">{emailMessage() ?? ''}</span>
          </div>
        </Show>
        <p data-testid="changes">{changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
        <button type="button" data-testid="save" disabled={!canSave()} onClick={() => save()}>
          save
        </button>
        <button
          type="button"
          data-testid="reset"
          disabled={isSaving() || baseline() === null}
          onClick={() => reset()}
        >
          reset
        </button>
        <p data-testid="status">{status()}</p>
      </section>
    </main>
  );
}
