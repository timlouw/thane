import { Service, signal } from '@angular/core';
import { fetchPeople, Person, savePerson, SaveResult } from '../api.js';

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The list of people, and the saves that are in the air. */
@Service()
export class PeopleStore {
  /** null until the list has been answered once */
  readonly people = signal<Person[] | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly refreshError = signal<string | null>(null);
  private readonly savingIds = signal<ReadonlySet<number>>(new Set());
  private asked = 0;
  private shown = 0;

  async load(): Promise<void> {
    const request = ++this.asked;
    this.loadError.set(null);
    this.refreshError.set(null);
    try {
      const people = await fetchPeople();
      // An answer older than the one on the page is dropped.
      if (request > this.shown) {
        this.shown = request;
        this.people.set(people);
        this.loadError.set(null);
      }
    } catch (error) {
      if (request !== this.asked) return;
      if (this.people() === null) this.loadError.set(messageOf(error));
      else this.refreshError.set(messageOf(error));
    }
  }

  isSaving(id: number): boolean {
    return this.savingIds().has(id);
  }

  async save(id: number, name: string, email: string): Promise<SaveResult> {
    this.savingIds.update((ids) => new Set(ids).add(id));
    try {
      const result = await savePerson(id, name, email);
      if (result.ok) void this.load();
      return result;
    } finally {
      this.savingIds.update((ids) => new Set([...ids].filter((other) => other !== id)));
    }
  }
}
