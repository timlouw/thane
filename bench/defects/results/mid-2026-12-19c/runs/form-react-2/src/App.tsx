import { useEffect, useRef, useState } from 'react';
import { fetchPeople, fetchPerson, savePerson } from './api.js';

type Person = { id: number; name: string };
type Profile = { id: number; name: string; email: string };
type Errors = { name?: string; email?: string };

type PeopleState = {
  status: 'loading' | 'ready' | 'error';
  list: Person[];
  error: string;
  refreshError: string;
};

type ProfileState =
  | { kind: 'none' }
  | { kind: 'loading'; id: number }
  | { kind: 'error'; id: number; message: string }
  | { kind: 'ready'; key: number; profile: Profile };

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function checkName(v: string): string {
  return v.trim() === '' ? 'name is required' : '';
}
function checkEmail(v: string): string {
  if (v.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'email is not valid';
}

type Status = { kind: 'none' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'refused' } | { kind: 'failed'; message: string };

function statusText(s: Status): string {
  switch (s.kind) {
    case 'saving':
      return 'saving';
    case 'saved':
      return 'saved';
    case 'refused':
      return 'please fix the marked fields';
    case 'failed':
      return `could not save: ${s.message}`;
    default:
      return '';
  }
}

function ProfileForm({ initial, onSaved }: { initial: Profile; onSaved: () => void }) {
  const [saved, setSaved] = useState<Profile>(initial);
  const [name, setName] = useState(initial.name);
  const [email, setEmail] = useState(initial.email);
  const [serverErr, setServerErr] = useState<Errors>({});
  const [status, setStatus] = useState<Status>({ kind: 'none' });

  const nameMsg = serverErr.name ?? checkName(name);
  const emailMsg = serverErr.email ?? checkEmail(email);
  const changed = name !== saved.name || email !== saved.email;
  const saving = status.kind === 'saving';

  const save = () => {
    const id = saved.id;
    setStatus({ kind: 'saving' });
    savePerson(id, name, email).then(
      (r) => {
        if (r.ok) {
          setSaved(r.person);
          setName(r.person.name);
          setEmail(r.person.email);
          setServerErr({});
          setStatus({ kind: 'saved' });
          onSaved();
        } else {
          setServerErr(r.errors);
          setStatus({ kind: 'refused' });
        }
      },
      (e: unknown) => setStatus({ kind: 'failed', message: msg(e) }),
    );
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
      }}
    >
      <div>
        <input
          data-testid="name"
          value={name}
          disabled={saving}
          onChange={(e) => {
            setName(e.target.value);
            setServerErr((s) => ({ ...s, name: undefined }));
            setStatus({ kind: 'none' });
          }}
        />
        <span data-testid="name-message">{nameMsg}</span>
      </div>
      <div>
        <input
          data-testid="email"
          value={email}
          disabled={saving}
          onChange={(e) => {
            setEmail(e.target.value);
            setServerErr((s) => ({ ...s, email: undefined }));
            setStatus({ kind: 'none' });
          }}
        />
        <span data-testid="email-message">{emailMsg}</span>
      </div>
      <div data-testid="changes">{changed ? 'unsaved changes' : 'no unsaved changes'}</div>
      <button type="button" data-testid="save" disabled={saving || !changed || nameMsg !== '' || emailMsg !== ''} onClick={save}>
        Save
      </button>
      <button
        type="button"
        data-testid="reset"
        disabled={saving}
        onClick={() => {
          setName(saved.name);
          setEmail(saved.email);
          setServerErr({});
          setStatus({ kind: 'none' });
        }}
      >
        Reset
      </button>
      <div data-testid="status">{statusText(status)}</div>
    </form>
  );
}

export default function App() {
  const [people, setPeople] = useState<PeopleState>({ status: 'loading', list: [], error: '', refreshError: '' });
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [profile, setProfile] = useState<ProfileState>({ kind: 'none' });
  const peopleTok = useRef(0);
  const profTok = useRef(0);
  const started = useRef(false);

  const loadPeople = (initial: boolean) => {
    const t = ++peopleTok.current;
    setPeople((p) => (initial ? { ...p, status: 'loading', refreshError: '' } : { ...p, refreshError: '' }));
    fetchPeople().then(
      (list) => {
        if (t === peopleTok.current) setPeople({ status: 'ready', list, error: '', refreshError: '' });
      },
      (e: unknown) => {
        if (t !== peopleTok.current) return;
        setPeople((p) => (p.status === 'ready' ? { ...p, refreshError: msg(e) } : { ...p, status: 'error', error: msg(e), refreshError: '' }));
      },
    );
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    loadPeople(true);
  });

  const loadProfile = (id: number) => {
    const t = ++profTok.current;
    setProfile({ kind: 'loading', id });
    fetchPerson(id).then(
      (p) => {
        if (t === profTok.current) setProfile({ kind: 'ready', key: t, profile: p });
      },
      (e: unknown) => {
        if (t === profTok.current) setProfile({ kind: 'error', id, message: msg(e) });
      },
    );
  };

  const pick = (id: number) => {
    setPickedId(id);
    loadProfile(id);
  };

  return (
    <div>
      <section data-testid="people">
        {people.status === 'loading' && <div>loading people</div>}
        {people.status === 'error' && (
          <div>
            <div>{`people error: ${people.error}`}</div>
            <button type="button" data-testid="retry-people" onClick={() => loadPeople(true)}>
              Retry
            </button>
          </div>
        )}
        {people.status === 'ready' && (
          <ul>
            {people.list.map((p) => (
              <li key={p.id}>
                <button type="button" data-testid="person" aria-current={p.id === pickedId ? 'true' : undefined} onClick={() => pick(p.id)}>
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" data-testid="refresh" onClick={() => loadPeople(false)}>
          Refresh
        </button>
        {people.refreshError !== '' && <div>{`could not refresh: ${people.refreshError}`}</div>}
      </section>
      <section data-testid="profile">
        {profile.kind === 'none' && <div>pick a person</div>}
        {profile.kind === 'loading' && <div>loading profile</div>}
        {profile.kind === 'error' && (
          <div>
            <div>{`profile error: ${profile.message}`}</div>
            <button type="button" data-testid="retry-profile" onClick={() => loadProfile(profile.id)}>
              Retry
            </button>
          </div>
        )}
        {profile.kind === 'ready' && (
          <ProfileForm key={profile.key} initial={profile.profile} onSaved={() => loadPeople(false)} />
        )}
      </section>
    </div>
  );
}
