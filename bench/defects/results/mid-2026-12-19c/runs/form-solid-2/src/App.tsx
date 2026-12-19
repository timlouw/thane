import { createSignal, For, Show, onSettled } from 'solid-js';
import { fetchPeople, fetchPerson, savePerson } from './api.js';
import type { Person, Profile, FieldErrors } from './api.js';

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function checkName(v: string): string {
  return v.trim() === '' ? 'name is required' : '';
}
function checkEmail(v: string): string {
  if (v.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'email is not valid';
}

export default function App() {
  // people
  const [people, setPeople] = createSignal<Person[] | null>(null);
  const [peopleLoading, setPeopleLoading] = createSignal(true);
  const [peopleError, setPeopleError] = createSignal('');
  const [refreshError, setRefreshError] = createSignal('');
  let peopleReq = 0;

  const loadPeople = () => {
    const req = ++peopleReq;
    setRefreshError('');
    if (people() === null) {
      setPeopleError('');
      setPeopleLoading(true);
    }
    fetchPeople().then(
      (list) => {
        if (req !== peopleReq) return;
        setPeople(list);
        setPeopleError('');
        setPeopleLoading(false);
      },
      (e) => {
        if (req !== peopleReq) return;
        if (people() === null) {
          setPeopleError(msg(e));
          setPeopleLoading(false);
        } else {
          setRefreshError(msg(e));
        }
      },
    );
  };

  // profile
  const [pickedId, setPickedId] = createSignal<number | null>(null);
  const [pstate, setPstate] = createSignal<'none' | 'loading' | 'error' | 'ready'>('none');
  const [perror, setPerror] = createSignal('');
  const [saved, setSaved] = createSignal<Profile>({ id: 0, name: '', email: '' });
  const [name, setName] = createSignal('');
  const [email, setEmail] = createSignal('');
  const [serverErrors, setServerErrors] = createSignal<FieldErrors>({});
  const [saving, setSaving] = createSignal(false);
  const [status, setStatus] = createSignal('');
  let gen = 0;

  const loadProfile = (id: number) => {
    const g = ++gen;
    setPickedId(id);
    setPstate('loading');
    setSaving(false);
    setStatus('');
    setServerErrors({});
    fetchPerson(id).then(
      (p) => {
        if (g !== gen) return;
        setSaved(p);
        setName(p.name);
        setEmail(p.email);
        setServerErrors({});
        setStatus('');
        setPstate('ready');
      },
      (e) => {
        if (g !== gen) return;
        setPerror(msg(e));
        setPstate('error');
      },
    );
  };

  const nameMsg = () => serverErrors().name ?? checkName(name());
  const emailMsg = () => serverErrors().email ?? checkEmail(email());
  const dirty = () => name() !== saved().name || email() !== saved().email;
  const canSave = () => !nameMsg() && !emailMsg() && dirty() && !saving();

  const pick = (id: number) => {
    if (pickedId() === id) return;
    loadProfile(id);
  };

  const editName = (v: string) => {
    setName(v);
    setServerErrors((s) => ({ ...s, name: undefined }));
    setStatus('');
  };
  const editEmail = (v: string) => {
    setEmail(v);
    setServerErrors((s) => ({ ...s, email: undefined }));
    setStatus('');
  };

  const reset = () => {
    setName(saved().name);
    setEmail(saved().email);
    setServerErrors({});
    setStatus('');
  };

  const save = () => {
    if (!canSave()) return;
    const g = gen;
    const id = saved().id;
    setSaving(true);
    setStatus('saving');
    savePerson(id, name(), email()).then(
      (r) => {
        if (r.ok) loadPeople();
        if (g !== gen) return;
        setSaving(false);
        if (r.ok) {
          setSaved(r.person);
          setName(r.person.name);
          setEmail(r.person.email);
          setServerErrors({});
          setStatus('saved');
        } else {
          setServerErrors({ name: r.errors.name, email: r.errors.email });
          setStatus('please fix the marked fields');
        }
      },
      (e) => {
        if (g !== gen) return;
        setSaving(false);
        setStatus('could not save: ' + msg(e));
      },
    );
  };

  onSettled(() => {
    loadPeople();
  });

  return (
    <div>
      <section>
        <div data-testid="people">
          <Show when={people() !== null}>
            <For each={people()!}>
              {(p) => (
                <div
                  data-testid="person"
                  role="button"
                  aria-current={pickedId() === p.id ? 'true' : undefined}
                  onClick={() => pick(p.id)}
                >
                  {p.name}
                </div>
              )}
            </For>
          </Show>
          <Show when={people() === null && peopleLoading()}>
            <p>loading people</p>
          </Show>
          <Show when={people() === null && !peopleLoading() && peopleError() !== ''}>
            <p>people error: {peopleError()}</p>
            <button data-testid="retry-people" onClick={() => loadPeople()}>
              retry
            </button>
          </Show>
          <Show when={refreshError() !== ''}>
            <p>could not refresh: {refreshError()}</p>
          </Show>
          <button data-testid="refresh" onClick={() => loadPeople()}>
            refresh
          </button>
        </div>
      </section>
      <section data-testid="profile">
        <Show when={pstate() === 'none'}>
          <p>pick a person</p>
        </Show>
        <Show when={pstate() === 'loading'}>
          <p>loading profile</p>
        </Show>
        <Show when={pstate() === 'error'}>
          <p>profile error: {perror()}</p>
          <button data-testid="retry-profile" onClick={() => pickedId() !== null && loadProfile(pickedId()!)}>
            retry
          </button>
        </Show>
        <Show when={pstate() === 'ready'}>
          <div>
            <input
              data-testid="name"
              value={name()}
              disabled={saving()}
              onInput={(e) => editName(e.currentTarget.value)}
            />
            <span data-testid="name-message">{nameMsg()}</span>
          </div>
          <div>
            <input
              data-testid="email"
              value={email()}
              disabled={saving()}
              onInput={(e) => editEmail(e.currentTarget.value)}
            />
            <span data-testid="email-message">{emailMsg()}</span>
          </div>
          <p data-testid="changes">{dirty() ? 'unsaved changes' : 'no unsaved changes'}</p>
          <button data-testid="save" disabled={!canSave()} onClick={save}>
            save
          </button>
          <button data-testid="reset" disabled={saving()} onClick={reset}>
            reset
          </button>
          <p data-testid="status">{status()}</p>
        </Show>
      </section>
    </div>
  );
}
