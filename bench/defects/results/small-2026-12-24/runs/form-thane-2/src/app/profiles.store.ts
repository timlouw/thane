import { action, computed, linked, signal } from 'thane';
import { fetchPeople, fetchPerson, savePerson, type SaveResult } from '../api.js';

type Messages = { name?: string | undefined; email?: string | undefined };

/** the id of the person picked last, or null */
export const picked = signal<number | null>(null);
/** the ids of the saves in the air, one entry per save */
const saves = signal<number[]>([]);
/** the server's messages, shown in place of a field's own until that field is edited */
const serverErrors = signal<Messages>({});
/** the line under the form */
export const status = signal('');

/** the list of people; reloading keeps the rows until the answer */
export const people = computed(async () => fetchPeople());

/** the profile asked for, tagged with the id it was asked for */
export const fetched = computed(async () => {
  const id = picked();
  if (id === null) return null;
  return { id, person: await fetchPerson(id) };
});

/** the profile as last loaded or saved, only while it is the one picked */
export const current = linked(() => {
  const found = fetched();
  if (!found || found.id !== picked()) return null;
  return found.person;
});

export const nameField = linked(() => current()?.name ?? '');
export const emailField = linked(() => current()?.email ?? '');

const nameCheck = computed(() => (nameField().trim() === '' ? 'name is required' : ''));
const emailCheck = computed(() => {
  const value = emailField();
  if (value.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : 'email is not valid';
});

export const nameMessage = computed(() => serverErrors().name ?? nameCheck());
export const emailMessage = computed(() => serverErrors().email ?? emailCheck());

export const changed = computed(() => {
  const profile = current();
  return profile !== null && (nameField() !== profile.name || emailField() !== profile.email);
});

/** a save of the person picked is in the air */
export const busy = computed(() => {
  const id = picked();
  return id !== null && saves().includes(id);
});

export const canSave = computed(
  () => changed() && nameMessage() === '' && emailMessage() === '' && !busy(),
);

/** a click on a row: picks that person, and drops what was typed for the one before */
export const pick = (id: number) => {
  picked(id);
  serverErrors({});
  status('');
};

export const editName = () => {
  serverErrors({ ...serverErrors(), name: undefined });
  status('');
};

export const editEmail = () => {
  serverErrors({ ...serverErrors(), email: undefined });
  status('');
};

export const reset = () => {
  const profile = current();
  nameField(profile?.name ?? '');
  emailField(profile?.email ?? '');
  serverErrors({});
  status('');
};

/** savePerson, turned into a value: a rejection is returned, not thrown */
const attempt = async (id: number, name: string, email: string): Promise<SaveResult | Error> => {
  try {
    return await savePerson(id, name, email);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
};

export const save = action(async (request: { id: number; name: string; email: string }) => {
  const { id } = request;
  saves([...saves(), id]);
  if (picked() === id) status('saving');
  const answer = await attempt(id, request.name, request.email);
  const index = saves().indexOf(id);
  saves(saves().filter((_, position) => position !== index));
  if (answer instanceof Error) {
    if (picked() === id) status(`could not save: ${answer.message}`);
    return;
  }
  if (answer.ok) {
    people.reload();
    if (picked() === id) {
      current(answer.person);
      serverErrors({});
      status('saved');
    }
    return;
  }
  if (picked() === id) {
    serverErrors(answer.errors);
    status('please fix the marked fields');
  }
});

/** the form's Save button */
export const submit = () => {
  const id = picked();
  if (id === null) return;
  save({ id, name: nameField(), email: emailField() });
};
