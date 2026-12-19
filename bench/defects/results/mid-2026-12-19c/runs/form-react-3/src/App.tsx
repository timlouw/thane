import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPeople, fetchPerson, savePerson } from './api.js';
import type { FieldErrors, Person, Profile } from './api.js';

type PeopleState = {
  list: Person[] | null;
  loading: boolean;
  error: string | null;
  refreshError: string | null;
};

type ProfileState =
  | { kind: 'none' }
  | { kind: 'loading'; id: number; seq: number }
  | { kind: 'error'; id: number; seq: number; message: string }
  | { kind: 'ready'; id: number; seq: number; profile: Profile };

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function checkName(v: string): string {
  return v.trim() === '' ? 'name is required' : '';
}
function checkEmail(v: string): string {
  if (v.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'email is not valid';
}

type Status = '' | 'saving' | 'saved' | 'fix' | { failed: string };

function Form({ profile, onSaved }: { profile: Profile; onSaved: () => void }) {
  const [base, setBase] = useState<Profile>(profile);
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email);
  const [server, setServer] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>('');
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const nameMsg = server.name ?? checkName(name);
  const emailMsg = server.email ?? checkEmail(email);
  const dirty = name !== base.name || email !== base.email;
  const canSave = !nameMsg && !emailMsg && dirty && !saving;

  const save = () => {
    if (!canSave) return;
    setSaving(true);
    setStatus('saving');
    savePerson(profile.id, name, email).then(
      (res) => {
        if (res.ok) onSaved();
        if (!mounted.current) return;
        setSaving(false);
        if (res.ok) {
          setBase(res.person);
          setName(res.person.name);
          setEmail(res.person.email);
          setServer({});
          setStatus('saved');
        } else {
          setServer(res.errors);
          setStatus('fix');
        }
      },
      (e: unknown) => {
        if (!mounted.current) return;
        setSaving(false);
        setStatus({ failed: msg(e) });
      },
    );
  };

  const statusText = status === '' ? '' : typeof status === 'string' ? (status === 'saving' ? 'saving' : status === 'saved' ? 'saved' : 'please fix the marked fields') : `could not save: ${status.failed}`;

  return (
    <div>
      <div>
        <input
          data-testid="name"
          value={name}
          disabled={saving}
          onChange={(e) => {
            setName(e.target.value);
            setServer((s) => ({ ...s, name: undefined }));
            setStatus('');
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
            setServer((s) => ({ ...s, email: undefined }));
            setStatus('');
          }}
        />
        <span data-testid="email-message">{emailMsg}</span>
      </div>
      <div data-testid="changes">{dirty ? 'unsaved changes' : 'no unsaved changes'}</div>
      <button data-testid="save" disabled={!canSave} onClick={save}>
        Save
      </button>
      <button
        data-testid="reset"
        disabled={saving}
        onClick={() => {
          setName(base.name);
          setEmail(base.email);
          setServer({});
          setStatus('');
        }}
      >
        Reset
      </button>
      <div data-testid="status">{statusText}</div>
    </div>
  );
}

export default function App() {
  const [people, setPeople] = useState<PeopleState>({ list: null, loading: true, error: null, refreshError: null });
  const peopleSeq = useRef(0);
  const started = useRef(false);

  const loadPeople = useCallback(() => {
    const seq = ++peopleSeq.current;
    setPeople((p) => ({ ...p, loading: p.list === null, error: null, refreshError: null }));
    fetchPeople().then(
      (list) => {
        if (seq !== peopleSeq.current) return;
        setPeople({ list, loading: false, error: null, refreshError: null });
      },
      (e: unknown) => {
        if (seq !== peopleSeq.current) return;
        setPeople((p) =>
          p.list === null
            ? { list: null, loading: false, error: msg(e), refreshError: null }
            : { ...p, loading: false, refreshError: msg(e) },
        );
      },
    );
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    loadPeople();
  }, [loadPeople]);

  const [pstate, setPstate] = useState<ProfileState>({ kind: 'none' });
  const pseq = useRef(0);

  const loadProfile = (id: number) => {
    const seq = ++pseq.current;
    setPstate({ kind: 'loading', id, seq });
    fetchPerson(id).then(
      (profile) => {
        if (seq !== pseq.current) return;
        setPstate({ kind: 'ready', id, seq, profile });
      },
      (e: unknown) => {
        if (seq !== pseq.current) return;
        setPstate({ kind: 'error', id, seq, message: msg(e) });
      },
    );
  };

  const pickedId = pstate.kind === 'none' ? null : pstate.id;

  return (
    <div>
      <section data-testid="people">
        {people.error !== null ? (
          <div>
            <span>{`people error: ${people.error}`}</span>
            <button data-testid="retry-people" onClick={loadPeople}>
              Retry
            </button>
          </div>
        ) : people.list === null ? (
          <div>loading people</div>
        ) : (
          <div>
            {people.list.map((p) => (
              <div
                key={p.id}
                data-testid="person"
                aria-current={p.id === pickedId ? 'true' : undefined}
                onClick={() => {
                  if (p.id !== pickedId) loadProfile(p.id);
                }}
              >
                {p.name}
              </div>
            ))}
          </div>
        )}
        <button data-testid="refresh" onClick={loadPeople}>
          Refresh
        </button>
        {people.refreshError !== null && <div>{`could not refresh: ${people.refreshError}`}</div>}
      </section>
      <section data-testid="profile">
        {pstate.kind === 'none' && <div>pick a person</div>}
        {pstate.kind === 'loading' && <div>loading profile</div>}
        {pstate.kind === 'error' && (
          <div>
            <span>{`profile error: ${pstate.message}`}</span>
            <button data-testid="retry-profile" onClick={() => loadProfile(pstate.id)}>
              Retry
            </button>
          </div>
        )}
        {pstate.kind === 'ready' && <Form key={pstate.seq} profile={pstate.profile} onSaved={loadPeople} />}
      </section>
    </div>
  );
}
