export type Person = { id: number; name: string };
export type Profile = { id: number; name: string; email: string };
export type FieldErrors = { name?: string; email?: string };
export type SaveResult = { ok: true; person: Profile } | { ok: false; errors: FieldErrors };
export function fetchPeople(): Promise<Person[]>;
export function fetchPerson(id: number): Promise<Profile>;
export function savePerson(id: number, name: string, email: string): Promise<SaveResult>;
