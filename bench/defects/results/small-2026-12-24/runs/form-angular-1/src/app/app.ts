import { Component, computed, signal } from '@angular/core';
import { fetchPeople, fetchPerson, savePerson, type FieldErrors, type Person, type Profile } from '../api.js';

type ProfileState = 'none' | 'loading' | 'error' | 'ready';

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function nameProblem(name: string): string | null {
  return name.trim() === '' ? 'name is required' : null;
}

function emailProblem(email: string): string | null {
  if (email.trim() === '') return 'email is required';
  return EMAIL_SHAPE.test(email) ? null : 'email is not valid';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Component({
  selector: 'app-root',
  template: `
    <main>
      <h1>Profiles</h1>

      <section data-testid="people" aria-labelledby="people-heading">
        <h2 id="people-heading">People</h2>
        @if (peopleLoaded()) {
          <button type="button" data-testid="refresh" (click)="loadPeople()">Refresh</button>
          @if (peopleRefreshError(); as message) {
            <p role="alert">{{ message }}</p>
          }
          <ul>
            @for (person of people(); track person.id) {
              <li>
                <button
                  type="button"
                  data-testid="person"
                  [attr.aria-current]="picked() === person.id ? 'true' : null"
                  (click)="pick(person.id)"
                >{{ person.name }}</button>
              </li>
            }
          </ul>
        } @else {
          @if (peopleLoadError(); as message) {
            <p>people error: {{ message }}</p>
            <button type="button" data-testid="retry-people" (click)="loadPeople()">Retry</button>
          } @else {
            <p>loading people</p>
          }
        }
      </section>

      <section data-testid="profile" aria-labelledby="profile-heading">
        <h2 id="profile-heading">Profile</h2>
        @switch (profileState()) {
          @case ('none') {
            <p>pick a person</p>
          }
          @case ('loading') {
            <p>loading profile</p>
          }
          @case ('error') {
            <p>profile error: {{ profileError() }}</p>
            <button type="button" data-testid="retry-profile" (click)="retryProfile()">Retry</button>
          }
          @case ('ready') {
            <form (submit)="submit($event)" novalidate>
              <div>
                <label for="name-input">Name</label>
                <input
                  id="name-input"
                  data-testid="name"
                  type="text"
                  #nameInput
                  [value]="name()"
                  [disabled]="saving()"
                  [attr.aria-invalid]="nameMessage() ? 'true' : null"
                  aria-describedby="name-message"
                  (input)="editName(nameInput.value)"
                />
                <p id="name-message" data-testid="name-message">{{ nameMessage() }}</p>
              </div>
              <div>
                <label for="email-input">Email</label>
                <input
                  id="email-input"
                  data-testid="email"
                  type="text"
                  #emailInput
                  [value]="email()"
                  [disabled]="saving()"
                  [attr.aria-invalid]="emailMessage() ? 'true' : null"
                  aria-describedby="email-message"
                  (input)="editEmail(emailInput.value)"
                />
                <p id="email-message" data-testid="email-message">{{ emailMessage() }}</p>
              </div>
              <p data-testid="changes">{{ dirty() ? 'unsaved changes' : 'no unsaved changes' }}</p>
              <button type="submit" data-testid="save" [disabled]="!canSave()">Save</button>
              <button type="button" data-testid="reset" [disabled]="saving() || !saved()" (click)="reset()">Reset</button>
            </form>
          }
        }
        <p data-testid="status" role="status">{{ status() }}</p>
      </section>
    </main>
  `,
})
export class App {
  // People list
  readonly people = signal<Person[]>([]);
  readonly peopleLoaded = signal(false);
  readonly peopleLoadError = signal<string | null>(null);
  readonly peopleRefreshError = signal<string | null>(null);
  private listRequest = 0;

  // Picked person and their profile form
  readonly picked = signal<number | null>(null);
  readonly session = signal(0);
  readonly profileState = signal<ProfileState>('none');
  readonly profileError = signal<string | null>(null);
  readonly saved = signal<Profile | null>(null);
  readonly name = signal('');
  readonly email = signal('');
  readonly serverErrors = signal<FieldErrors>({});
  readonly status = signal('');
  readonly savingSession = signal<number | null>(null);

  readonly nameMessage = computed(() => this.serverErrors().name ?? nameProblem(this.name()));
  readonly emailMessage = computed(() => this.serverErrors().email ?? emailProblem(this.email()));
  readonly dirty = computed(() => {
    const saved = this.saved();
    return saved !== null && (saved.name !== this.name() || saved.email !== this.email());
  });
  readonly saving = computed(() => this.savingSession() !== null && this.savingSession() === this.session());
  readonly canSave = computed(
    () =>
      this.profileState() === 'ready' &&
      this.dirty() &&
      this.nameMessage() === null &&
      this.emailMessage() === null &&
      !this.saving(),
  );

  constructor() {
    void this.loadPeople();
  }

  async loadPeople(): Promise<void> {
    const request = ++this.listRequest;
    this.peopleLoadError.set(null);
    this.peopleRefreshError.set(null);
    try {
      const list = await fetchPeople();
      if (request !== this.listRequest) return;
      this.people.set(list);
      this.peopleLoaded.set(true);
    } catch (error) {
      if (request !== this.listRequest) return;
      const message = errorMessage(error);
      if (this.peopleLoaded()) {
        this.peopleRefreshError.set(`could not refresh: ${message}`);
      } else {
        this.peopleLoadError.set(message);
      }
    }
  }

  pick(id: number): void {
    const session = this.session() + 1;
    this.session.set(session);
    this.picked.set(id);
    this.profileState.set('loading');
    this.profileError.set(null);
    this.saved.set(null);
    this.name.set('');
    this.email.set('');
    this.serverErrors.set({});
    this.status.set('');
    this.savingSession.set(null);
    void this.fetchProfile(id, session);
  }

  retryProfile(): void {
    const id = this.picked();
    if (id === null) return;
    this.profileState.set('loading');
    this.profileError.set(null);
    void this.fetchProfile(id, this.session());
  }

  private async fetchProfile(id: number, session: number): Promise<void> {
    try {
      const profile = await fetchPerson(id);
      if (session !== this.session()) return;
      this.saved.set(profile);
      this.name.set(profile.name);
      this.email.set(profile.email);
      this.serverErrors.set({});
      this.profileState.set('ready');
    } catch (error) {
      if (session !== this.session()) return;
      this.profileError.set(errorMessage(error));
      this.profileState.set('error');
    }
  }

  editName(value: string): void {
    this.name.set(value);
    this.clearServerError('name');
  }

  editEmail(value: string): void {
    this.email.set(value);
    this.clearServerError('email');
  }

  private clearServerError(field: keyof FieldErrors): void {
    this.serverErrors.update((errors) => {
      const next = { ...errors };
      delete next[field];
      return next;
    });
    this.status.set('');
  }

  submit(event: Event): void {
    event.preventDefault();
    void this.save();
  }

  async save(): Promise<void> {
    const profile = this.saved();
    if (!this.canSave() || profile === null) return;
    const session = this.session();
    const name = this.name();
    const email = this.email();
    this.savingSession.set(session);
    this.status.set('saving');
    try {
      const result = await savePerson(profile.id, name, email);
      if (result.ok) void this.loadPeople();
      if (session !== this.session()) return;
      this.savingSession.set(null);
      if (result.ok) {
        this.saved.set(result.person);
        this.name.set(result.person.name);
        this.email.set(result.person.email);
        this.serverErrors.set({});
        this.status.set('saved');
      } else {
        this.serverErrors.set(result.errors);
        this.status.set('please fix the marked fields');
      }
    } catch (error) {
      if (session !== this.session()) return;
      this.savingSession.set(null);
      this.status.set(`could not save: ${errorMessage(error)}`);
    }
  }

  reset(): void {
    const profile = this.saved();
    if (profile === null) return;
    this.name.set(profile.name);
    this.email.set(profile.email);
    this.serverErrors.set({});
    this.status.set('');
  }
}
