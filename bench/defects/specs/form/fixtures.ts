import type { App } from '../../harness/app.ts';

export const PEOPLE = [
  { id: 1, name: 'Ann Lee' },
  { id: 2, name: 'Bob Stone' },
  { id: 3, name: 'Cy Park' },
];
export const NAMES = ['Ann Lee', 'Bob Stone', 'Cy Park'];
export const ANN = { id: 1, name: 'Ann Lee', email: 'ann@example.com' };
export const BOB = { id: 2, name: 'Bob Stone', email: 'bob@example.com' };
type Profile = typeof ANN;

/** the list with one person's name changed */
export const renamed = (id: number, name: string): typeof PEOPLE =>
  PEOPLE.map((person) => (person.id === id ? { ...person, name } : person));
/** the key of a save in the air */
export const saving = (id: number, name: string, email: string): string => `savePerson:${id},${name},${email}`;
/** the answers of a save */
export const took = (person: Profile) => ({ ok: true, person });
export const refused = (errors: { name?: string; email?: string }) => ({ ok: false, errors });

/** the list loaded */
export async function listed(app: App): Promise<void> {
  await app.land('fetchPeople:', PEOPLE);
}

/** the list loaded, and one person picked with their profile */
export async function picked(app: App, profile: Profile = ANN): Promise<void> {
  await listed(app);
  await app.clickText('person', profile.name);
  await app.land(`fetchPerson:${profile.id}`, profile);
}

/** the form holds this profile */
export async function holds(app: App, name: string, email: string): Promise<void> {
  await app.value('name', name);
  await app.value('email', email);
}

/** the field shows no message: its element is empty, or there is none */
export async function noMessage(app: App, field: 'name' | 'email'): Promise<void> {
  const text = await app.text(`${field}-message`);
  if (text) throw new Error(`expected [${field}-message] to be empty, it shows "${text}"`);
}
