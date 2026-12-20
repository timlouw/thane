import { computed, signal } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

export const picked = signal<number | null>(null);

export const people = computed(async () => fetchPeople());

export const profile = computed(async () => {
  const id = picked();
  if (id === null) return undefined;
  return fetchPerson(id);
});

export type SaveRequest = { form: number; id: number; name: string; email: string };

export const request = signal<SaveRequest | undefined>(undefined);

export const outcome = computed(async () => {
  const r = request();
  if (!r) return undefined;
  const result = await savePerson(r.id, r.name, r.email);
  if (result.ok) people.reload();
  return { form: r.form, result };
});
