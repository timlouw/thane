// The reference profile form in Solid 2.0. The profile is an async memo of the pick, so the answer of an earlier
// pick is dropped. What the fields hold are writable derived signals of `base`, the profile as last loaded or saved:
// typing writes them, and they follow `base` again when it changes (a new pick, or a save the server took). The
// server's messages and the status are writable derived signals too, of the fields they belong to, so an edit
// clears them. A save is an action that belongs to the pick it was made in; what it writes it lands at once with
// onFlush, since the action goes on to read the list again.
import { action, createMemo, createSignal, Errored, For, isPending, Loading, onFlush, Show } from 'solid-js';
import { type Person, type Profile, type SaveResult, fetchPeople, fetchPerson, savePerson } from './api.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const nameCheck = (name: string): string | undefined => (name.trim() === '' ? 'name is required' : undefined);
const emailCheck = (email: string): string | undefined =>
  email.trim() === '' ? 'email is required' : EMAIL.test(email) ? undefined : 'email is not valid';
const message = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown));

/** a promise to yield in an action, typed */
function* ask<T>(promise: Promise<T>): Generator<Promise<T>, T, T> {
  return yield promise;
}

export default function App() {
  // The first read is the signal's own, so <Loading> and <Errored> show it. A later read is written here by an
  // action when it arrives: a read that fails then leaves the rows as they are
  const [people, setPeople] = createSignal<Person[]>(() => fetchPeople());
  const [refreshError, setRefreshError] = createSignal('');
  function* readList(): Generator<Promise<Person[]>, void, Person[]> {
    onFlush(() => setRefreshError(''));
    try {
      setPeople(yield* ask(fetchPeople()));
    } catch (thrown) {
      onFlush(() => setRefreshError(`could not refresh: ${message(thrown)}`));
    }
  }
  const read = action(readList);

  const [picked, setPicked] = createSignal<number>();
  /** counts the picks: picking the person shown again loads them again */
  const [pickNo, setPickNo] = createSignal(0);
  const pick = (id: number): void => {
    setPicked(id);
    setPickNo((n) => n + 1);
    setOutcome('');
  };
  const profile = createMemo(async (): Promise<Profile | undefined> => {
    const id = picked();
    pickNo();
    return id === undefined ? undefined : fetchPerson(id);
  });

  /** the profile as last loaded or saved */
  const [base, setBase] = createSignal<Profile | undefined>(() => profile());
  const [name, setName] = createSignal(() => base()?.name ?? '');
  const [email, setEmail] = createSignal(() => base()?.email ?? '');
  // The server's message for a field, until the field is edited
  const [nameRefused, setNameRefused] = createSignal<string | undefined>(() => (name(), undefined));
  const [emailRefused, setEmailRefused] = createSignal<string | undefined>(() => (email(), undefined));
  const nameMessage = createMemo(() => nameRefused() ?? nameCheck(name()));
  const emailMessage = createMemo(() => emailRefused() ?? emailCheck(email()));
  const unsaved = createMemo(() => name() !== (base()?.name ?? '') || email() !== (base()?.email ?? ''));

  /** the pick whose save is in the air */
  const [savingPick, setSavingPick] = createSignal<number>();
  const saving = createMemo(() => savingPick() === pickNo());
  const canSave = createMemo(() => !saving() && unsaved() && !nameMessage() && !emailMessage());
  // What the status reads once a save has answered, until a field is edited or another person is picked. A plain
  // signal the edits clear: derived from the fields, it would be cleared by the save that changes them as well
  const [outcome, setOutcome] = createSignal('');
  const edit = (setField: (value: string) => void, value: string): void => {
    setField(value);
    setOutcome('');
  };

  const save = action(function* (mine: number, id: number, name: string, email: string) {
    onFlush(() => {
      setSavingPick(mine);
      setOutcome('');
    });
    let result: SaveResult;
    try {
      result = yield* ask(savePerson(id, name, email));
    } catch (thrown) {
      onFlush(() => {
        setSavingPick((now) => (now === mine ? undefined : now));
        if (pickNo() === mine) setOutcome(`could not save: ${message(thrown)}`);
      });
      return;
    }
    onFlush(() => {
      setSavingPick((now) => (now === mine ? undefined : now));
      if (pickNo() !== mine) return;
      if (result.ok) {
        setBase(result.person);
        setOutcome('saved');
      } else {
        setNameRefused(result.errors.name);
        setEmailRefused(result.errors.email);
        setOutcome('please fix the marked fields');
      }
    });
    if (result.ok) yield* readList();
  });
  const reset = (): void => {
    setName(base()?.name ?? '');
    setEmail(base()?.email ?? '');
    setNameRefused(undefined);
    setEmailRefused(undefined);
    setOutcome('');
  };

  return (
    <main>
      <section data-testid="people">
        <button data-testid="refresh" onClick={() => read()}>
          refresh
        </button>
        {/* `on`: after a retry <Errored> keeps the error up until the answer. This shows the fallback meanwhile */}
        <Loading on={isPending(() => people())} fallback={<p>loading people</p>}>
          <Errored
            fallback={(error, retry) => (
              <p>
                people error: {message(error())}{' '}
                <button data-testid="retry-people" onClick={retry}>
                  retry
                </button>
              </p>
            )}
          >
            <ul>
              <For each={people()}>
                {(person) => (
                  <li
                    data-testid="person"
                    aria-current={person.id === picked() ? 'true' : undefined}
                    onClick={() => pick(person.id)}
                  >
                    {person.name}
                  </li>
                )}
              </For>
            </ul>
          </Errored>
        </Loading>
        <Show when={refreshError()}>
          <p>{refreshError()}</p>
        </Show>
      </section>
      <section data-testid="profile">
        <Show when={picked() !== undefined} fallback={<p>pick a person</p>}>
          <Loading on={isPending(() => profile())} fallback={<p>loading profile</p>}>
            <Errored
              fallback={(error, retry) => (
                <p>
                  profile error: {message(error())}{' '}
                  <button data-testid="retry-profile" onClick={retry}>
                    retry
                  </button>
                </p>
              )}
            >
              <Show when={profile()}>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const id = picked();
                    if (canSave() && id !== undefined) save(pickNo(), id, name(), email());
                  }}
                >
                  <label>
                    Name{' '}
                    <input
                      data-testid="name"
                      value={name()}
                      disabled={saving()}
                      onInput={(event) => edit(setName, event.currentTarget.value)}
                    />
                  </label>
                  <p data-testid="name-message">{nameMessage() ?? ''}</p>
                  <label>
                    Email{' '}
                    <input
                      data-testid="email"
                      value={email()}
                      disabled={saving()}
                      onInput={(event) => edit(setEmail, event.currentTarget.value)}
                    />
                  </label>
                  <p data-testid="email-message">{emailMessage() ?? ''}</p>
                  <p data-testid="changes">{unsaved() ? 'unsaved changes' : 'no unsaved changes'}</p>
                  <button data-testid="save" type="submit" disabled={!canSave()}>
                    Save
                  </button>{' '}
                  <button data-testid="reset" type="button" disabled={saving()} onClick={reset}>
                    Reset
                  </button>
                  <p data-testid="status">{saving() ? 'saving' : outcome()}</p>
                </form>
              </Show>
            </Errored>
          </Loading>
        </Show>
      </section>
    </main>
  );
}
