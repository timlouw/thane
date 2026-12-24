import { Service, signal } from '@angular/core';
import { fetchPeople } from '../api.js';
import type { Person } from '../api.js';

/** The list of people. Only the answer to the latest request counts. */
@Service()
export class PeopleStore {
  readonly people = signal<Person[] | null>(null);
  /** why the latest request failed, or null */
  readonly error = signal<string | null>(null);
  private latest = 0;

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    const request = ++this.latest;
    this.error.set(null);
    try {
      const people = await fetchPeople();
      if (request === this.latest) this.people.set(people);
    } catch (error) {
      if (request === this.latest) this.error.set((error as Error).message);
    }
  }
}
