import { Component, computed, signal } from '@angular/core';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';
import type { FieldErrors, Person } from '../api.js';
import { emailRule, nameRule } from './validation';

type ProfileState = 'idle' | 'loading' | 'error' | 'ready';
type Values = { name: string; email: string };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

@Component({
  selector: 'app-root',
  template: `
    <h1>Profiles</h1>

    <section data-testid="people" aria-labelledby="people-heading">
      <h2 id="people-heading">People</h2>
      @if (people(); as list) {
        <ul>
          @for (person of list; track person.id) {
            <li>
              <button
                type="button"
                data-testid="person"
                [attr.aria-current]="person.id === picked() ? 'true' : null"
                (click)="pick(person.id)"
              >
                {{ person.name }}
              </button>
            </li>
          }
        </ul>
      } @else if (peopleLoading()) {
        <p>loading people</p>
      } @else {
        <p>people error: {{ peopleError() }}</p>
        <button type="button" data-testid="retry-people" (click)="loadPeople()">Try again</button>
      }
      @if (refreshError(); as message) {
        <p role="alert">could not refresh: {{ message }}</p>
      }
      <button type="button" data-testid="refresh" (click)="loadPeople()">Refresh</button>
    </section>

    <section data-testid="profile" aria-labelledby="profile-heading">
      <h2 id="profile-heading">Profile</h2>
      @switch (profileState()) {
        @case ('idle') {
          <p>pick a person</p>
        }
        @case ('loading') {
          <p>loading profile</p>
        }
        @case ('error') {
          <p role="alert">profile error: {{ profileError() }}</p>
          <button type="button" data-testid="retry-profile" (click)="retryProfile()">Try again</button>
        }
        @case ('ready') {
          <form (submit)="$event.preventDefault(); save()">
            <div>
              <label for="name">Name</label>
              <input
                id="name"
                data-testid="name"
                type="text"
                autocomplete="off"
                #nameInput
                [value]="name()"
                [disabled]="saving()"
                [attr.aria-invalid]="nameMessage() ? 'true' : null"
                aria-describedby="name-message"
                (input)="editName(nameInput.value)"
              />
              <div id="name-message" data-testid="name-message">{{ nameMessage() }}</div>
            </div>
            <div>
              <label for="email">Email</label>
              <input
                id="email"
                data-testid="email"
                type="text"
                autocomplete="off"
                #emailInput
                [value]="email()"
                [disabled]="saving()"
                [attr.aria-invalid]="emailMessage() ? 'true' : null"
                aria-describedby="email-message"
                (input)="editEmail(emailInput.value)"
              />
              <div id="email-message" data-testid="email-message">{{ emailMessage() }}</div>
            </div>
            <div>
              <button type="submit" data-testid="save" [disabled]="!canSave()">Save</button>
              <button type="button" data-testid="reset" [disabled]="saving()" (click)="reset()">Reset</button>
            </div>
          </form>
        }
      }
    </section>

    <p data-testid="changes">{{ dirty() ? 'unsaved changes' : 'no unsaved changes' }}</p>
    <p data-testid="status" role="status">{{ status() }}</p>
  `,
})
export class App {
  // The people list. Only the latest request may change it.
  private peopleToken = 0;
  protected readonly people = signal<readonly Person[] | null>(null);
  protected readonly peopleLoading = signal(true);
  protected readonly peopleError = signal('');
  protected readonly refreshError = signal<string | null>(null);

  // The picked person. Only the latest pick (its generation) may change the form or the status.
  private generation = 0;
  protected readonly picked = signal<number | null>(null);
  protected readonly profileState = signal<ProfileState>('idle');
  protected readonly profileError = signal('');
  protected readonly name = signal('');
  protected readonly email = signal('');
  protected readonly baseline = signal<Values>({ name: '', email: '' });
  protected readonly serverErrors = signal<FieldErrors>({});
  protected readonly saving = signal(false);
  protected readonly status = signal('');

  protected readonly nameMessage = computed(() => this.serverErrors().name ?? nameRule(this.name()));
  protected readonly emailMessage = computed(() => this.serverErrors().email ?? emailRule(this.email()));
  protected readonly dirty = computed(() => {
    const base = this.baseline();
    return this.name() !== base.name || this.email() !== base.email;
  });
  protected readonly canSave = computed(
    () =>
      this.profileState() === 'ready' &&
      !this.saving() &&
      this.dirty() &&
      this.nameMessage() === null &&
      this.emailMessage() === null,
  );

  constructor() {
    void this.loadPeople();
  }

  protected async loadPeople(): Promise<void> {
    const token = ++this.peopleToken;
    this.refreshError.set(null);
    if (this.people() === null) {
      this.peopleLoading.set(true);
      this.peopleError.set('');
    }
    try {
      const list = await fetchPeople();
      if (token !== this.peopleToken) {
        return;
      }
      this.people.set(list);
      this.peopleLoading.set(false);
      this.peopleError.set('');
    } catch (err) {
      if (token !== this.peopleToken) {
        return;
      }
      if (this.people() === null) {
        this.peopleError.set(errorMessage(err));
        this.peopleLoading.set(false);
      } else {
        this.refreshError.set(errorMessage(err));
      }
    }
  }

  protected pick(id: number): void {
    const gen = ++this.generation;
    this.picked.set(id);
    this.profileState.set('loading');
    this.name.set('');
    this.email.set('');
    this.baseline.set({ name: '', email: '' });
    this.serverErrors.set({});
    this.saving.set(false);
    this.status.set('');
    void this.loadProfile(id, gen);
  }

  protected retryProfile(): void {
    const id = this.picked();
    if (id === null) {
      return;
    }
    const gen = ++this.generation;
    this.profileState.set('loading');
    void this.loadProfile(id, gen);
  }

  private async loadProfile(id: number, gen: number): Promise<void> {
    try {
      const person = await fetchPerson(id);
      if (gen !== this.generation) {
        return;
      }
      this.baseline.set({ name: person.name, email: person.email });
      this.name.set(person.name);
      this.email.set(person.email);
      this.profileState.set('ready');
    } catch (err) {
      if (gen !== this.generation) {
        return;
      }
      this.profileError.set(errorMessage(err));
      this.profileState.set('error');
    }
  }

  protected editName(value: string): void {
    this.name.set(value);
    this.serverErrors.update((errors) => ({ email: errors.email }));
    this.status.set('');
  }

  protected editEmail(value: string): void {
    this.email.set(value);
    this.serverErrors.update((errors) => ({ name: errors.name }));
    this.status.set('');
  }

  protected reset(): void {
    const base = this.baseline();
    this.name.set(base.name);
    this.email.set(base.email);
    this.serverErrors.set({});
    this.status.set('');
  }

  protected async save(): Promise<void> {
    const id = this.picked();
    if (id === null || !this.canSave()) {
      return;
    }
    const gen = this.generation;
    const name = this.name();
    const email = this.email();
    this.saving.set(true);
    this.status.set('saving');
    try {
      const result = await savePerson(id, name, email);
      const current = gen === this.generation;
      if (result.ok) {
        if (current) {
          this.name.set(result.person.name);
          this.email.set(result.person.email);
          this.baseline.set({ name: result.person.name, email: result.person.email });
          this.serverErrors.set({});
          this.saving.set(false);
          this.status.set('saved');
        }
        void this.loadPeople();
      } else if (current) {
        this.serverErrors.set(result.errors);
        this.saving.set(false);
        this.status.set('please fix the marked fields');
      }
    } catch (err) {
      if (gen === this.generation) {
        this.saving.set(false);
        this.status.set(`could not save: ${errorMessage(err)}`);
      }
    }
  }
}
