import { useCallback, useEffect, useReducer, useRef } from 'react';
import { fetchPeople, fetchPerson, savePerson } from './api.js';
import type { FieldErrors, Person, Profile } from './api.js';

type Field = 'name' | 'email';

type PeopleView =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; rows: Person[]; refreshError: string | null };

type ProfileView =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready' };

type Notice =
  | { kind: 'none' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'refused' }
  | { kind: 'failed'; message: string };

interface State {
  /** the latest request of the list; only its answer counts */
  listSeq: number;
  people: PeopleView;
  /** counts picks; only the answers of the person picked last count */
  pickSeq: number;
  picked: number | null;
  profile: ProfileView;
  /** the profile as last loaded or saved */
  baseline: Profile | null;
  name: string;
  email: string;
  serverErrors: FieldErrors;
  saving: boolean;
  notice: Notice;
}

type Action =
  | { type: 'peopleAsked'; seq: number }
  | { type: 'peopleLoaded'; seq: number; rows: Person[] }
  | { type: 'peopleFailed'; seq: number; message: string }
  | { type: 'pick'; seq: number; id: number }
  | { type: 'profileRequested'; seq: number }
  | { type: 'profileLoaded'; seq: number; profile: Profile }
  | { type: 'profileFailed'; seq: number; message: string }
  | { type: 'edit'; field: Field; value: string }
  | { type: 'reset' }
  | { type: 'saveStarted' }
  | { type: 'saved'; seq: number; person: Profile }
  | { type: 'refused'; seq: number; errors: FieldErrors }
  | { type: 'saveFailed'; seq: number; message: string };

const initial: State = {
  listSeq: 0,
  people: { status: 'loading' },
  pickSeq: 0,
  picked: null,
  profile: { status: 'none' },
  baseline: null,
  name: '',
  email: '',
  serverErrors: {},
  saving: false,
  notice: { kind: 'none' },
};

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function withoutServerError(errors: FieldErrors, field: Field): FieldErrors {
  const next: FieldErrors = { ...errors };
  delete next[field];
  return next;
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'peopleAsked':
      if (state.people.status === 'ready') {
        return { ...state, listSeq: action.seq, people: { ...state.people, refreshError: null } };
      }
      return { ...state, listSeq: action.seq, people: { status: 'loading' } };

    case 'peopleLoaded':
      if (action.seq !== state.listSeq) return state;
      return { ...state, people: { status: 'ready', rows: action.rows, refreshError: null } };

    case 'peopleFailed':
      if (action.seq !== state.listSeq) return state;
      if (state.people.status === 'ready') {
        return { ...state, people: { ...state.people, refreshError: action.message } };
      }
      return { ...state, people: { status: 'error', message: action.message } };

    case 'pick':
      return {
        ...state,
        pickSeq: action.seq,
        picked: action.id,
        profile: { status: 'loading' },
        baseline: null,
        name: '',
        email: '',
        serverErrors: {},
        saving: false,
        notice: { kind: 'none' },
      };

    case 'profileRequested':
      if (action.seq !== state.pickSeq) return state;
      return { ...state, profile: { status: 'loading' } };

    case 'profileLoaded':
      if (action.seq !== state.pickSeq) return state;
      return {
        ...state,
        profile: { status: 'ready' },
        baseline: action.profile,
        name: action.profile.name,
        email: action.profile.email,
        serverErrors: {},
        notice: { kind: 'none' },
      };

    case 'profileFailed':
      if (action.seq !== state.pickSeq) return state;
      return { ...state, profile: { status: 'error', message: action.message } };

    case 'edit':
      if (state.profile.status !== 'ready') return state;
      return {
        ...state,
        ...(action.field === 'name' ? { name: action.value } : { email: action.value }),
        serverErrors: withoutServerError(state.serverErrors, action.field),
        notice: { kind: 'none' },
      };

    case 'reset':
      if (state.baseline === null || state.saving) return state;
      return {
        ...state,
        name: state.baseline.name,
        email: state.baseline.email,
        serverErrors: {},
        notice: { kind: 'none' },
      };

    case 'saveStarted':
      return { ...state, saving: true, notice: { kind: 'saving' } };

    case 'saved':
      if (action.seq !== state.pickSeq) return state;
      return {
        ...state,
        saving: false,
        baseline: action.person,
        name: action.person.name,
        email: action.person.email,
        serverErrors: {},
        notice: { kind: 'saved' },
      };

    case 'refused':
      if (action.seq !== state.pickSeq) return state;
      return { ...state, saving: false, serverErrors: action.errors, notice: { kind: 'refused' } };

    case 'saveFailed':
      if (action.seq !== state.pickSeq) return state;
      return { ...state, saving: false, notice: { kind: 'failed', message: action.message } };
  }
}

function emailProblem(email: string): string | undefined {
  if (email.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? undefined : 'email is not valid';
}

function noticeText(notice: Notice): string {
  switch (notice.kind) {
    case 'none':
      return '';
    case 'saving':
      return 'saving';
    case 'saved':
      return 'saved';
    case 'refused':
      return 'please fix the marked fields';
    case 'failed':
      return `could not save: ${notice.message}`;
  }
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initial);
  const listSeq = useRef(0);
  const pickSeq = useRef(0);

  const askPeople = useCallback(() => {
    const seq = ++listSeq.current;
    dispatch({ type: 'peopleAsked', seq });
    fetchPeople().then(
      (rows) => dispatch({ type: 'peopleLoaded', seq, rows }),
      (e: unknown) => dispatch({ type: 'peopleFailed', seq, message: messageOf(e) }),
    );
  }, []);

  const loadProfile = useCallback((id: number, seq: number) => {
    fetchPerson(id).then(
      (profile) => dispatch({ type: 'profileLoaded', seq, profile }),
      (e: unknown) => dispatch({ type: 'profileFailed', seq, message: messageOf(e) }),
    );
  }, []);

  useEffect(() => {
    askPeople();
  }, [askPeople]);

  const pick = (id: number) => {
    if (id === state.picked) return;
    const seq = ++pickSeq.current;
    dispatch({ type: 'pick', seq, id });
    loadProfile(id, seq);
  };

  const retryProfile = () => {
    if (state.picked === null) return;
    const seq = pickSeq.current;
    dispatch({ type: 'profileRequested', seq });
    loadProfile(state.picked, seq);
  };

  const nameMessage =
    state.serverErrors.name ?? (state.name.trim() === '' ? 'name is required' : undefined);
  const emailMessage = state.serverErrors.email ?? emailProblem(state.email);
  const ready = state.profile.status === 'ready';
  const dirty =
    state.baseline !== null &&
    (state.name !== state.baseline.name || state.email !== state.baseline.email);
  const canSave = ready && !state.saving && !nameMessage && !emailMessage && dirty;

  const save = () => {
    if (!canSave || state.picked === null) return;
    const seq = pickSeq.current;
    const { picked, name, email } = state;
    dispatch({ type: 'saveStarted' });
    savePerson(picked, name, email).then(
      (result) => {
        if (result.ok) {
          dispatch({ type: 'saved', seq, person: result.person });
          askPeople();
        } else {
          dispatch({ type: 'refused', seq, errors: result.errors });
        }
      },
      (e: unknown) => dispatch({ type: 'saveFailed', seq, message: messageOf(e) }),
    );
  };

  const { people, profile } = state;

  return (
    <main>
      <section data-testid="people">
        <h2>People</h2>
        {people.status === 'loading' && <p>loading people</p>}
        {people.status === 'error' && (
          <>
            <p>people error: {people.message}</p>
            <button data-testid="retry-people" onClick={askPeople}>
              Retry
            </button>
          </>
        )}
        {people.status === 'ready' && (
          <ul>
            {people.rows.map((person) => {
              const current = person.id === state.picked;
              return (
                <li key={person.id}>
                  <button
                    data-testid="person"
                    aria-current={current ? 'true' : undefined}
                    onClick={() => pick(person.id)}
                  >
                    {person.name}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {people.status === 'ready' && people.refreshError !== null && (
          <p>could not refresh: {people.refreshError}</p>
        )}
        <button data-testid="refresh" onClick={askPeople}>
          Refresh
        </button>
      </section>

      <section data-testid="profile">
        {profile.status === 'none' && <p>pick a person</p>}
        {profile.status === 'loading' && <p>loading profile</p>}
        {profile.status === 'error' && (
          <>
            <p>profile error: {profile.message}</p>
            <button data-testid="retry-profile" onClick={retryProfile}>
              Retry
            </button>
          </>
        )}
        {profile.status === 'ready' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <label>
              Name
              <input
                data-testid="name"
                value={state.name}
                disabled={state.saving}
                onChange={(e) => dispatch({ type: 'edit', field: 'name', value: e.target.value })}
              />
            </label>
            <p data-testid="name-message">{nameMessage ?? ''}</p>
            <label>
              Email
              <input
                data-testid="email"
                value={state.email}
                disabled={state.saving}
                onChange={(e) => dispatch({ type: 'edit', field: 'email', value: e.target.value })}
              />
            </label>
            <p data-testid="email-message">{emailMessage ?? ''}</p>
            <button data-testid="save" type="submit" disabled={!canSave}>
              Save
            </button>
            <button
              data-testid="reset"
              type="button"
              disabled={state.saving}
              onClick={() => dispatch({ type: 'reset' })}
            >
              Reset
            </button>
          </form>
        )}
      </section>

      <p data-testid="changes">{dirty ? 'unsaved changes' : 'no unsaved changes'}</p>
      <p data-testid="status">{noticeText(state.notice)}</p>
    </main>
  );
}
