import { action, computed, linked, signal } from 'thane';
import { fetchPeople, fetchPerson, savePerson, type FieldErrors, type Profile } from '../api.js';

/** One pick of a person: a new object each time, so what belongs to an earlier pick is told apart */
export type Pick = { id: number };
export type Form = {
  pick: Pick;
  saved: Profile;
  name: string;
  email: string;
  refused: FieldErrors;
  status: string;
};

export const people = computed(async () => await fetchPeople());

export const picked = signal<Pick | null>(null);
export const pickPerson = (id: number) => {
  if (picked()?.id !== id) picked({ id });
};

export const profile = computed(async () => {
  const pick = picked();
  if (!pick) return null;
  const person = await fetchPerson(pick.id);
  return { pick, person };
});

const draft = linked((): Form | null => {
  const loaded = profile();
  if (!loaded) return null;
  const { pick, person } = loaded;
  return { pick, saved: person, name: person.name, email: person.email, refused: {}, status: '' };
});

/** The form of the person picked last, once their profile is in */
export const form = computed(() => {
  const current = draft();
  return current && current.pick === picked() ? current : null;
});

const nameProblem = (name: string) => (name.trim() ? '' : 'name is required');
const emailProblem = (email: string) => {
  if (!email.trim()) return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'email is not valid';
};

export const nameMessage = computed(() => {
  const current = form();
  return current ? (current.refused.name ?? nameProblem(current.name)) : '';
});
export const emailMessage = computed(() => {
  const current = form();
  return current ? (current.refused.email ?? emailProblem(current.email)) : '';
});
export const changed = computed(() => {
  const current = form();
  return !!current && (current.name !== current.saved.name || current.email !== current.saved.email);
});
export const status = computed(() => form()?.status ?? '');
/** A save of the form shown is in the air */
export const busy = computed(() => status() === 'saving');

/** The ids of the people a save is in the air for */
const inAir = signal<number[]>([]);
export const canSave = computed(() => {
  const current = form();
  return !!current && changed() && !nameMessage() && !emailMessage() && !inAir().includes(current.pick.id);
});

export const edit = (field: 'name' | 'email', value: string) => {
  const current = form();
  if (!current) return;
  const refused = { ...current.refused };
  delete refused[field];
  draft({ ...current, [field]: value, refused, status: '' });
};

export const reset = () => {
  const current = form();
  if (!current) return;
  const { name, email } = current.saved;
  draft({ ...current, name, email, refused: {}, status: '' });
};

/** Writes what a save ended with, unless another person was picked since it was made */
const answer = (pick: Pick, changes: Partial<Form>) => {
  const current = form();
  if (current && current.pick === pick) draft({ ...current, ...changes });
};

export const save = action(async () => {
  const current = form();
  if (!current || !canSave()) return;
  const { pick, name, email } = current;
  inAir([...inAir(), pick.id]);
  draft({ ...current, refused: {}, status: 'saving' });
  try {
    const result = await savePerson(pick.id, name, email);
    inAir(inAir().filter((id) => id !== pick.id));
    if (result.ok) {
      const { person } = result;
      answer(pick, { saved: person, name: person.name, email: person.email, status: 'saved' });
      people.reload();
    } else {
      answer(pick, { refused: result.errors, status: 'please fix the marked fields' });
    }
  } catch (error) {
    inAir(inAir().filter((id) => id !== pick.id));
    answer(pick, { status: `could not save: ${(error as Error).message}` });
  }
});
