import { Component, input, output, signal } from '@angular/core';
import { fetchPeople, type Person } from '../api.js';
import { errorText } from './rules';

/** The list of people. Picking a row emits its id; `reload()` asks for the list again. */
@Component({
  selector: 'app-people-list',
  template: `
    <section data-testid="people" aria-labelledby="people-heading">
      <h2 id="people-heading">People</h2>
      @switch (phase()) {
        @case ('loading') {
          <p>loading people</p>
        }
        @case ('error') {
          <p role="alert">people error: {{ failure() }}</p>
          <button type="button" data-testid="retry-people" (click)="reload()">Retry</button>
        }
        @case ('ready') {
          <ul>
            @for (person of people(); track person.id) {
              <li>
                <button
                  type="button"
                  data-testid="person"
                  [attr.aria-current]="person.id === selectedId() ? 'true' : null"
                  (click)="picked.emit(person.id)"
                >{{ person.name }}</button>
              </li>
            }
          </ul>
        }
      }
      <button type="button" data-testid="refresh" (click)="reload()">Refresh</button>
      @if (refreshFailure()) {
        <p role="alert">{{ refreshFailure() }}</p>
      }
    </section>
  `,
})
export class PeopleList {
  readonly selectedId = input<number | null>(null);
  readonly picked = output<number>();

  protected readonly people = signal<Person[]>([]);
  protected readonly phase = signal<'loading' | 'error' | 'ready'>('loading');
  protected readonly failure = signal('');
  protected readonly refreshFailure = signal('');

  /** whether a list has ever arrived: a failure before it is the page's error, after it a refresh failure */
  private loaded = false;
  /** the number of the latest ask; only its answer counts */
  private asks = 0;

  constructor() {
    this.reload();
  }

  reload(): void {
    const ask = ++this.asks;
    this.refreshFailure.set('');
    if (!this.loaded) this.phase.set('loading');
    fetchPeople().then(
      (people) => {
        if (ask !== this.asks) return;
        this.loaded = true;
        this.people.set(people);
        this.phase.set('ready');
      },
      (error: unknown) => {
        if (ask !== this.asks) return;
        if (this.loaded) {
          this.refreshFailure.set(`could not refresh: ${errorText(error)}`);
        } else {
          this.failure.set(errorText(error));
          this.phase.set('error');
        }
      },
    );
  }
}
