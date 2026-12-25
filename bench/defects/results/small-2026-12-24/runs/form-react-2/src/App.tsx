import { useCallback, useEffect, useReducer, useRef } from 'react';
import { fetchPeople, fetchPerson, savePerson } from './api.js';
import type { FieldErrors, Person, Profile } from './api.js';

type Field = 'name' | 'email';

type ReadyProfile = {
  phase: 'ready';
  id: number;
  /** the profile as last loaded or saved */
  loaded: { name: string; email: string };
  name: string;
  email: string;
  serverErrors: FieldErrors;
  status: string;
};

type ProfileView =
  | { phase: 'none' }
  | { phase: 'loading'; id: number }
  | { phase: 'error'; id: number; message: string }
  | ReadyProfile;

type PeopleView = {
  phase: 'loading' | 'ready' | 'failed';
  people: Person[];
  error: string;
  refreshError: string | null;
};

type State = {
  people: PeopleView;
  profile: ProfileView;
  /** ids of the profiles that have a save in the air */
  inAir: number[];
};

type Action =
  | { type: 'peopleStart' }
  | { type: 'peopleOk'; people: Person[] }
  | { type: 'peopleErr'; message: string }
  | { type: 'pick'; id: number }
  | { type: 'retry' }
  | { type: 'profileOk'; profile: Profile }
  | { type: 'profileErr'; message: string }
  | { type: 'edit'; field: Field; value: string }
  | { type: 'saveStart'; id: number }
  | { type: 'airDone'; id: number }
  | { type: 'saved'; person: Profile }
  | { type: 'refused'; errors: FieldErrors }
  | { type: 'saveFailed'; message: string }
  | { type: 'reset' };

const initial: State = {
  people: { phase: 'loading', people: [], error: '', refreshError: null },
  profile: { phase: 'none' },
  inAir: [],
};

function readyFrom(profile: Profile): ReadyProfile {
  return {
    phase: 'ready',
    id: profile.id,
    loaded: { name: profile.name, email: profile.email },
    name: profile.name,
    email: profile.email,
    serverErrors: {},
    status: '',
  };
}

function withoutServerError(errors: FieldErrors, field: Field): FieldErrors {
  return field === 'name' ? { ...errors, name: undefined } : { ...errors, email: undefined };
}

function reducer(state: State, action: Action): State {
  const { people, profile } = state;
  switch (action.type) {
    case 'peopleStart':
      return people.phase === 'ready'
        ? { ...state, people: { ...people, refreshError: null } }
        : { ...state, people: { ...people, phase: 'loading', error: '' } };
    case 'peopleOk':
      return { ...state, people: { phase: 'ready', people: action.people, error: '', refreshError: null } };
    case 'peopleErr':
      return people.phase === 'ready'
        ? { ...state, people: { ...people, refreshError: action.message } }
        : { ...state, people: { ...people, phase: 'failed', error: action.message } };
    case 'pick':
      return { ...state, profile: { phase: 'loading', id: action.id } };
    case 'retry':
      return profile.phase === 'error' ? { ...state, profile: { phase: 'loading', id: profile.id } } : state;
    case 'profileOk':
      return profile.phase === 'loading' ? { ...state, profile: readyFrom(action.profile) } : state;
    case 'profileErr':
      return profile.phase === 'loading'
        ? { ...state, profile: { phase: 'error', id: profile.id, message: action.message } }
        : state;
    case 'edit': {
      if (profile.phase !== 'ready') return state;
      const changed = action.field === 'name' ? { name: action.value } : { email: action.value };
      return {
        ...state,
        profile: {
          ...profile,
          ...changed,
          serverErrors: withoutServerError(profile.serverErrors, action.field),
          status: '',
        },
      };
    }
    case 'saveStart':
      return profile.phase === 'ready'
        ? { ...state, inAir: [...state.inAir, action.id], profile: { ...profile, status: 'saving' } }
        : state;
    case 'airDone':
      return { ...state, inAir: state.inAir.filter((id) => id !== action.id) };
    case 'saved':
      return profile.phase === 'ready'
        ? { ...state, profile: { ...readyFrom(action.person), id: profile.id, status: 'saved' } }
        : state;
    case 'refused':
      return profile.phase === 'ready'
        ? {
            ...state,
            profile: { ...profile, serverErrors: action.errors, status: 'please fix the marked fields' },
          }
        : state;
    case 'saveFailed':
      return profile.phase === 'ready'
        ? { ...state, profile: { ...profile, status: `could not save: ${action.message}` } }
        : state;
    case 'reset':
      return profile.phase === 'ready'
        ? {
            ...state,
            profile: {
              ...profile,
              name: profile.loaded.name,
              email: profile.loaded.email,
              serverErrors: {},
              status: '',
            },
          }
        : state;
  }
}

function nameError(name: string): string | undefined {
  return name.trim() === '' ? 'name is required' : undefined;
}

function emailError(email: string): string | undefined {
  if (email.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? undefined : 'email is not valid';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initial);
  // The latest people request, and the latest pick or profile request: answers to older ones are ignored.
  const peopleSeq = useRef(0);
  const token = useRef(0);
  const started = useRef(false);

  const requestPeople = useCallback(() => {
    const seq = ++peopleSeq.current;
    fetchPeople().then(
      (people) => {
        if (seq === peopleSeq.current) dispatch({ type: 'peopleOk', people });
      },
      (error: unknown) => {
        if (seq === peopleSeq.current) dispatch({ type: 'peopleErr', message: messageOf(error) });
      },
    );
  }, []);

  const loadPeople = useCallback(() => {
    dispatch({ type: 'peopleStart' });
    requestPeople();
  }, [requestPeople]);

  useEffect(() => {
    // StrictMode runs effects twice; the list is asked for once.
    if (started.current) return;
    started.current = true;
    requestPeople();
  }, [requestPeople]);

  const loadProfile = useCallback((id: number, mine: number) => {
    fetchPerson(id).then(
      (profile) => {
        if (token.current === mine) dispatch({ type: 'profileOk', profile });
      },
      (error: unknown) => {
        if (token.current === mine) dispatch({ type: 'profileErr', message: messageOf(error) });
      },
    );
  }, []);

  function pickPerson(id: number) {
    const current = state.profile;
    if (current.phase !== 'none' && current.phase !== 'error' && current.id === id) return;
    token.current += 1;
    dispatch({ type: 'pick', id });
    loadProfile(id, token.current);
  }

  function retryProfile() {
    if (state.profile.phase !== 'error') return;
    dispatch({ type: 'retry' });
    loadProfile(state.profile.id, token.current);
  }

  function save(ready: ReadyProfile) {
    const { id, name, email } = ready;
    const mine = token.current;
    dispatch({ type: 'saveStart', id });
    savePerson(id, name, email).then(
      (result) => {
        dispatch({ type: 'airDone', id });
        const current = token.current === mine;
        if (result.ok) {
          if (current) dispatch({ type: 'saved', person: result.person });
          loadPeople();
        } else if (current) {
          dispatch({ type: 'refused', errors: result.errors });
        }
      },
      (error: unknown) => {
        dispatch({ type: 'airDone', id });
        if (token.current === mine) dispatch({ type: 'saveFailed', message: messageOf(error) });
      },
    );
  }

  const { people, profile } = state;
  const ready = profile.phase === 'ready' ? profile : null;
  const selectedId = profile.phase === 'none' ? null : profile.id;
  const inAir = selectedId !== null && state.inAir.includes(selectedId);
  const nameMsg = ready ? ready.serverErrors.name || nameError(ready.name) : undefined;
  const emailMsg = ready ? ready.serverErrors.email || emailError(ready.email) : undefined;
  const dirty = ready !== null && (ready.name !== ready.loaded.name || ready.email !== ready.loaded.email);
  const canSave = ready !== null && !nameMsg && !emailMsg && dirty && !inAir;

  return (
    <main>
      <section data-testid="people">
        {people.phase === 'loading' && <p>loading people</p>}
        {people.phase === 'failed' && (
          <>
            <p>{`people error: ${people.error}`}</p>
            <button type="button" data-testid="retry-people" onClick={loadPeople}>
              retry
            </button>
          </>
        )}
        {people.refreshError !== null && <p>{`could not refresh: ${people.refreshError}`}</p>}
        <ul>
          {people.people.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                data-testid="person"
                aria-current={person.id === selectedId ? 'true' : undefined}
                onClick={() => pickPerson(person.id)}
              >
                {person.name}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" data-testid="refresh" onClick={loadPeople}>
          refresh
        </button>
      </section>

      <section data-testid="profile">
        {profile.phase === 'none' && <p>pick a person</p>}
        {profile.phase === 'loading' && <p>loading profile</p>}
        {profile.phase === 'error' && (
          <>
            <p>{`profile error: ${profile.message}`}</p>
            <button type="button" data-testid="retry-profile" onClick={retryProfile}>
              retry
            </button>
          </>
        )}

        {ready && (
          <label>
            Name
            <input
              data-testid="name"
              value={ready.name}
              disabled={inAir}
              onChange={(e) => dispatch({ type: 'edit', field: 'name', value: e.target.value })}
            />
          </label>
        )}
        <p data-testid="name-message">{nameMsg ?? ''}</p>

        {ready && (
          <label>
            Email
            <input
              data-testid="email"
              value={ready.email}
              disabled={inAir}
              onChange={(e) => dispatch({ type: 'edit', field: 'email', value: e.target.value })}
            />
          </label>
        )}
        <p data-testid="email-message">{emailMsg ?? ''}</p>

        <p data-testid="changes">{ready ? (dirty ? 'unsaved changes' : 'no unsaved changes') : ''}</p>

        <button
          type="button"
          data-testid="save"
          disabled={!canSave}
          onClick={() => {
            if (ready) save(ready);
          }}
        >
          save
        </button>
        <button
          type="button"
          data-testid="reset"
          disabled={!ready || inAir}
          onClick={() => dispatch({ type: 'reset' })}
        >
          reset
        </button>
        <p data-testid="status">{ready ? ready.status : ''}</p>
      </section>
    </main>
  );
}
