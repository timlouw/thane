import { action, batch, computed, signal } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

export type Person = { id: number; name: string };
export type Profile = { id: number; name: string; email: string };

// people
export const list = signal<Person[] | null>(null);
export const failure = signal('');
export const pending = signal(true);
let peopleSeq = 0;

export const loadPeople = action(async () => {
  const mine = ++peopleSeq;
  batch(() => {
    failure('');
    pending(true);
  });
  try {
    const result = await fetchPeople();
    if (mine !== peopleSeq) return;
    batch(() => {
      list(result);
      pending(false);
    });
  } catch (error) {
    if (mine !== peopleSeq) return;
    batch(() => {
      failure(error instanceof Error ? error.message : String(error));
      pending(false);
    });
  }
});

// profile
export const picked = signal<number | null>(null);
export const state = signal<'idle' | 'loading' | 'error' | 'ready'>('idle');
export const profileError = signal('');
export const base = signal<Profile | null>(null);
export const name = signal('');
export const email = signal('');
export const nameServer = signal('');
export const emailServer = signal('');
export const saving = signal(false);
export const status = signal('');
let generation = 0;

export const nameMessage = computed(() => {
  if (nameServer()) return nameServer();
  return name().trim() === '' ? 'name is required' : '';
});
export const emailMessage = computed(() => {
  if (emailServer()) return emailServer();
  if (email().trim() === '') return 'email is required';
  return /^[^ @]+@[^ @]+\.[^ @]+$/.test(email()) ? '' : 'email is not valid';
});
export const dirty = computed(() => {
  const b = base();
  return b !== null && (name() !== b.name || email() !== b.email);
});
export const canSave = computed(() => dirty() && !nameMessage() && !emailMessage() && !saving());

const load = action(async (id: number, mine: number) => {
  try {
    const profile = await fetchPerson(id);
    if (mine !== generation) return;
    batch(() => {
      base(profile);
      name(profile.name);
      email(profile.email);
      state('ready');
    });
  } catch (error) {
    if (mine !== generation) return;
    batch(() => {
      profileError(error instanceof Error ? error.message : String(error));
      state('error');
    });
  }
});

const start = (id: number) => {
  const mine = ++generation;
  batch(() => {
    picked(id);
    state('loading');
    profileError('');
    base(null);
    name('');
    email('');
    nameServer('');
    emailServer('');
    saving(false);
    status('');
  });
  load(id, mine);
};

export const pick = (id: number) => start(id);
export const retryProfile = () => {
  const id = picked();
  if (id !== null) start(id);
};

export const editName = (event: Event) =>
  batch(() => {
    name((event.target as HTMLInputElement).value);
    nameServer('');
    status('');
  });
export const editEmail = (event: Event) =>
  batch(() => {
    email((event.target as HTMLInputElement).value);
    emailServer('');
    status('');
  });

export const reset = () => {
  const b = base();
  if (b === null) return;
  batch(() => {
    name(b.name);
    email(b.email);
    nameServer('');
    emailServer('');
    status('');
  });
};

export const save = action(async () => {
  const b = base();
  if (b === null || !canSave()) return;
  const mine = generation;
  const n = name();
  const e = email();
  batch(() => {
    saving(true);
    status('saving');
  });
  try {
    const result = await savePerson(b.id, n, e);
    if (result.ok) loadPeople();
    if (mine !== generation) return;
    if (result.ok) {
      batch(() => {
        base(result.person);
        name(result.person.name);
        email(result.person.email);
        saving(false);
        status('saved');
      });
    } else {
      batch(() => {
        nameServer(result.errors.name ?? '');
        emailServer(result.errors.email ?? '');
        saving(false);
        status('please fix the marked fields');
      });
    }
  } catch (error) {
    if (mine !== generation) return;
    batch(() => {
      saving(false);
      status(`could not save: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
});
