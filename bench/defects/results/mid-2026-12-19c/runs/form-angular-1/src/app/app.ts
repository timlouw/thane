import { Component, computed, signal } from '@angular/core';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';
import type { FieldErrors, Person, Profile } from '../api.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Component({
  selector: 'app-root',
  template: `
    <section data-testid="people" aria-label="people">
      @if (people() === null) {
        @if (peopleError() !== null) {
          <p>people error: {{ peopleError() }}</p>
          <button type="button" data-testid="retry-people" (click)="loadPeople()">retry</button>
        } @else {
          <p>loading people</p>
        }
      } @else {
        <button type="button" data-testid="refresh" (click)="loadPeople()">refresh</button>
        @if (refreshError() !== null) {
          <p>could not refresh: {{ refreshError() }}</p>
        }
        <ul>
          @for (p of people(); track p.id) {
            <li>
              <button
                type="button"
                data-testid="person"
                [attr.aria-current]="p.id === pickedId() ? 'true' : null"
                (click)="pick(p.id)"
              >
                {{ p.name }}
              </button>
            </li>
          }
        </ul>
      }
    </section>

    <section data-testid="profile" aria-label="profile">
      @switch (phase()) {
        @case ('none') {
          <p>pick a person</p>
        }
        @case ('loading') {
          <p>loading profile</p>
        }
        @case ('error') {
          <p>profile error: {{ profileError() }}</p>
          <button type="button" data-testid="retry-profile" (click)="load()">retry</button>
        }
        @case ('ready') {
          <div>
            <label for="name">name</label>
            <input
              id="name"
              data-testid="name"
              [value]="name()"
              [disabled]="saving()"
              (input)="editName($event)"
            />
            <span data-testid="name-message">{{ nameMessage() }}</span>
          </div>
          <div>
            <label for="email">email</label>
            <input
              id="email"
              data-testid="email"
              [value]="email()"
              [disabled]="saving()"
              (input)="editEmail($event)"
            />
            <span data-testid="email-message">{{ emailMessage() }}</span>
          </div>
          <p data-testid="changes">{{ dirty() ? 'unsaved changes' : 'no unsaved changes' }}</p>
          <button type="button" data-testid="save" [disabled]="!canSave()" (click)="save()">
            save
          </button>
          <button type="button" data-testid="reset" [disabled]="saving()" (click)="reset()">
            reset
          </button>
          <p data-testid="status">{{ status() }}</p>
        }
      }
    </section>
  `,
})
export class App {
  protected readonly people = signal<Person[] | null>(null);
  protected readonly peopleError = signal<string | null>(null);
  protected readonly refreshError = signal<string | null>(null);
  private peopleSeq = 0;

  protected readonly pickedId = signal<number | null>(null);
  protected readonly phase = signal<'none' | 'loading' | 'error' | 'ready'>('none');
  protected readonly profileError = signal('');
  private loadSeq = 0;

  private readonly base = signal<Profile>({ id: 0, name: '', email: '' });
  protected readonly name = signal('');
  protected readonly email = signal('');
  private readonly serverErrors = signal<FieldErrors>({});
  protected readonly saving = signal(false);
  protected readonly status = signal('');

  protected readonly nameMessage = computed(
    () => this.serverErrors().name ?? (this.name().trim() === '' ? 'name is required' : ''),
  );
  protected readonly emailMessage = computed(() => {
    const server = this.serverErrors().email;
    if (server !== undefined) return server;
    const e = this.email();
    if (e.trim() === '') return 'email is required';
    return EMAIL.test(e) ? '' : 'email is not valid';
  });
  protected readonly dirty = computed(
    () => this.name() !== this.base().name || this.email() !== this.base().email,
  );
  protected readonly canSave = computed(
    () => this.nameMessage() === '' && this.emailMessage() === '' && this.dirty() && !this.saving(),
  );

  constructor() {
    this.loadPeople();
  }

  protected loadPeople(): void {
    const seq = ++this.peopleSeq;
    this.refreshError.set(null);
    this.peopleError.set(null);
    fetchPeople().then(
      (list) => {
        if (seq !== this.peopleSeq) return;
        this.people.set(list);
      },
      (err: unknown) => {
        if (seq !== this.peopleSeq) return;
        if (this.people() === null) this.peopleError.set(message(err));
        else this.refreshError.set(message(err));
      },
    );
  }

  protected pick(id: number): void {
    this.pickedId.set(id);
    this.load();
  }

  protected load(): void {
    const id = this.pickedId();
    if (id === null) return;
    const seq = ++this.loadSeq;
    this.phase.set('loading');
    this.saving.set(false);
    this.status.set('');
    this.serverErrors.set({});
    fetchPerson(id).then(
      (p) => {
        if (seq !== this.loadSeq) return;
        this.base.set(p);
        this.name.set(p.name);
        this.email.set(p.email);
        this.phase.set('ready');
      },
      (err: unknown) => {
        if (seq !== this.loadSeq) return;
        this.profileError.set(message(err));
        this.phase.set('error');
      },
    );
  }

  protected editName(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
    this.serverErrors.update((e) => ({ ...e, name: undefined }));
    this.status.set('');
  }

  protected editEmail(event: Event): void {
    this.email.set((event.target as HTMLInputElement).value);
    this.serverErrors.update((e) => ({ ...e, email: undefined }));
    this.status.set('');
  }

  protected reset(): void {
    this.name.set(this.base().name);
    this.email.set(this.base().email);
    this.serverErrors.set({});
    this.status.set('');
  }

  protected save(): void {
    const id = this.pickedId();
    if (id === null || !this.canSave()) return;
    const seq = this.loadSeq;
    this.saving.set(true);
    this.status.set('saving');
    savePerson(id, this.name(), this.email()).then(
      (result) => {
        if (result.ok) this.loadPeople();
        if (seq !== this.loadSeq) return;
        this.saving.set(false);
        if (result.ok) {
          this.base.set(result.person);
          this.name.set(result.person.name);
          this.email.set(result.person.email);
          this.serverErrors.set({});
          this.status.set('saved');
        } else {
          this.serverErrors.set(result.errors);
          this.status.set('please fix the marked fields');
        }
      },
      (err: unknown) => {
        if (seq !== this.loadSeq) return;
        this.saving.set(false);
        this.status.set('could not save: ' + message(err));
      },
    );
  }
}
