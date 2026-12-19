import { action, batch, computed, signal } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';
import type { Person, Profile } from '../api.js';

export type FieldErrors = { name?: string; email?: string };

// people
export const people = signal<Person[] | null>(null);
export const peopleError = signal<string>('');
export const refreshError = signal<string>('');
let peopleToken = 0;

export const loadPeople = action(async () => {
  const token = ++peopleToken;
  batch(() => {
    peopleError('');
    refreshError('');
  });
  try {
    const list = await fetchPeople();
    if (token !== peopleToken) return;
    batch(() => {
      people(list);
      peopleError('');
      refreshError('');
    });
  } catch (error) {
    if (token !== peopleToken) return;
    const message = error instanceof Error ? error.message : String(error);
    if (people() === null) peopleError(message);
    else refreshError(message);
  }
});

// profile
export const selected = signal<number | null>(null);
export const profileState = signal<'none' | 'loading' | 'error' | 'ready'>('none');
export const profileError = signal<string>('');
export const loaded = signal<Profile | null>(null);
export const name = signal('');
export const email = signal('');
export const serverErrors = signal<FieldErrors>({});
export const status = signal('');
export const saving = signal(false);
let profileToken = 0;

export const nameMessage = computed(() => {
  const server = serverErrors().name;
  if (server) return server;
  return name().trim() === '' ? 'name is required' : '';
});
export const emailMessage = computed(() => {
  const server = serverErrors().email;
  if (server) return server;
  const value = email();
  if (value.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : 'email is not valid';
});
export const dirty = computed(() => {
  const base = loaded();
  return base !== null && (name() !== base.name || email() !== base.email);
});
export const canSave = computed(() => !nameMessage() && !emailMessage() && dirty() && !saving());

export const loadProfile = action(async (id: number) => {
  const token = ++profileToken;
  batch(() => {
    selected(id);
    profileState('loading');
    profileError('');
    loaded(null);
    serverErrors({});
    status('');
    saving(false);
    name('');
    email('');
  });
  try {
    const profile = await fetchPerson(id);
    if (token !== profileToken) return;
    batch(() => {
      loaded(profile);
      name(profile.name);
      email(profile.email);
      profileState('ready');
    });
  } catch (error) {
    if (token !== profileToken) return;
    batch(() => {
      profileError(error instanceof Error ? error.message : String(error));
      profileState('error');
    });
  }
});

export const retryProfile = () => {
  const id = selected();
  if (id !== null) loadProfile(id);
};

export const editName = () => {
  batch(() => {
    serverErrors({ ...serverErrors(), name: undefined });
    status('');
  });
};
export const editEmail = () => {
  batch(() => {
    serverErrors({ ...serverErrors(), email: undefined });
    status('');
  });
};

export const reset = () => {
  const base = loaded();
  if (base === null) return;
  batch(() => {
    name(base.name);
    email(base.email);
    serverErrors({});
    status('');
  });
};

export const save = action(async () => {
  const id = selected();
  if (id === null || !canSave()) return;
  const token = profileToken;
  batch(() => {
    saving(true);
    status('saving');
  });
  try {
    const result = await savePerson(id, name(), email());
    if (result.ok) loadPeople();
    if (token !== profileToken) return;
    if (result.ok) {
      batch(() => {
        loaded(result.person);
        name(result.person.name);
        email(result.person.email);
        serverErrors({});
        saving(false);
        status('saved');
      });
    } else {
      batch(() => {
        serverErrors(result.errors);
        saving(false);
        status('please fix the marked fields');
      });
    }
  } catch (error) {
    if (token !== profileToken) return;
    batch(() => {
      saving(false);
      status(`could not save: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
});

export const typeName = (value: string) => {
  name(value);
  editName();
};
export const typeEmail = (value: string) => {
  email(value);
  editEmail();
};
