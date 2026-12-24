import { Service, signal } from '@angular/core';
import { fetchPeople, type Person } from '../api.js';
import { errorMessage } from './error-message';

/** The list of people. Only the answer to the newest request is ever used. */
@Service()
export class PeopleStore {
  private readonly list = signal<Person[] | null>(null);
  private readonly failure = signal<string | null>(null);
  private latest = 0;

  /** null until the list has been read once */
  readonly people = this.list.asReadonly();
  /** why the newest request failed, until the list is asked for again */
  readonly error = this.failure.asReadonly();

  async load(): Promise<void> {
    const request = ++this.latest;
    this.failure.set(null);
    try {
      const people = await fetchPeople();
      if (request === this.latest) this.list.set(people);
    } catch (error) {
      if (request === this.latest) this.failure.set(errorMessage(error));
    }
  }
}
