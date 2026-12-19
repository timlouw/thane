import { action, computed, signal } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

type Person = { id: number; name: string };
type Profile = { id: number; name: string; email: string };

export const people = signal<Person[] | null>(null);
export const peopleError = signal('');
export const refreshError = signal('');
export const picked = signal<number | null>(null);
export const profileLoading = signal(false);
export const profileError = signal('');
export const loaded = signal<Profile | null>(null);
export const name = signal('');
export const email = signal('');
export const serverName = signal('');
export const serverEmail = signal('');
export const saving = signal(false);
export const status = signal('');

let peopleToken = 0;
let pickToken = 0;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const loadPeople = action(async () => {
  const token = ++peopleToken;
  refreshError('');
  if (people() === null) peopleError('');
  try {
    const list = await fetchPeople();
    if (token !== peopleToken) return;
    people(list);
    peopleError('');
  } catch (error) {
    if (token !== peopleToken) return;
    if (people() === null) peopleError(message(error));
    else refreshError(message(error));
  }
});

export const loadProfile = action(async (id: number, token: number) => {
  try {
    const profile = await fetchPerson(id);
    if (token !== pickToken) return;
    loaded(profile);
    name(profile.name);
    email(profile.email);
    profileLoading(false);
  } catch (error) {
    if (token !== pickToken) return;
    profileError(message(error));
    profileLoading(false);
  }
});

const clearForm = () => {
  loaded(null);
  name('');
  email('');
  serverName('');
  serverEmail('');
  saving(false);
  status('');
  profileError('');
};

export const pick = (id: number) => {
  const token = ++pickToken;
  clearForm();
  picked(id);
  profileLoading(true);
  void loadProfile(id, token);
};

export const retryProfile = () => {
  const id = picked();
  if (id === null) return;
  pick(id);
};

export const view = computed(() =>
  picked() === null ? 'none' : profileLoading() ? 'loading' : profileError() !== '' ? 'error' : 'form',
);

const localName = computed(() => (name().trim() === '' ? 'name is required' : ''));
const localEmail = computed(() => {
  const value = email();
  if (value.trim() === '') return 'email is required';
  return /^[^ @]+@[^ @]+\.[^ @]+$/.test(value) ? '' : 'email is not valid';
});
export const nameMessage = computed(() => serverName() || localName());
export const emailMessage = computed(() => serverEmail() || localEmail());
export const dirty = computed(() => {
  const base = loaded();
  return base !== null && (name() !== base.name || email() !== base.email);
});
export const canSave = computed(() => nameMessage() === '' && emailMessage() === '' && dirty() && !saving());

export const editName = (value: string) => {
  name(value);
  serverName('');
  status('');
};
export const editEmail = (value: string) => {
  email(value);
  serverEmail('');
  status('');
};
export const reset = () => {
  const base = loaded();
  if (base === null) return;
  name(base.name);
  email(base.email);
  serverName('');
  serverEmail('');
  status('');
};

export const save = action(async () => {
  const id = picked();
  if (id === null || !canSave()) return;
  const token = pickToken;
  saving(true);
  status('saving');
  let ok = false;
  try {
    const result = await savePerson(id, name(), email());
    if (result.ok) {
      ok = true;
      if (token === pickToken) {
        loaded(result.person);
        name(result.person.name);
        email(result.person.email);
        serverName('');
        serverEmail('');
        saving(false);
        status('saved');
      }
    } else if (token === pickToken) {
      serverName(result.errors.name ?? '');
      serverEmail(result.errors.email ?? '');
      saving(false);
      status('please fix the marked fields');
    }
  } catch (error) {
    if (token === pickToken) {
      saving(false);
      status(`could not save: ${message(error)}`);
    }
  }
  if (ok) void loadPeople();
});
