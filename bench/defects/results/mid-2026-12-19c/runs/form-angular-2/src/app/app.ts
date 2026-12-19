import { Component, computed, signal } from '@angular/core';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';
import type { FieldErrors, Person, Profile } from '../api.js';

type Field = 'name' | 'email';

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

@Component({
  selector: 'app-root',
  template: `
    <section data-testid="people">
      @if (people() === null && peopleError() === null) {
        <p>loading people</p>
      }
      @if (peopleError() !== null && people() === null) {
        <p>people error: {{ peopleError() }}</p>
        <button type="button" data-testid="retry-people" (click)="loadPeople()">retry</button>
      }
      @if (refreshError() !== null) {
        <p>could not refresh: {{ refreshError() }}</p>
      }
      <button type="button" data-testid="refresh" (click)="loadPeople()">refresh</button>
      @if (people(); as list) {
        <ul>
          @for (p of list; track p.id) {
            <li>
              <button
                type="button"
                data-testid="person"
                [attr.aria-current]="p.id === pickedId() ? 'true' : null"
                (click)="pick(p.id)"
              >{{ p.name }}</button>
            </li>
          }
        </ul>
      }
    </section>

    <section data-testid="profile">
      @switch (phase()) {
        @case ('none') {
          <p>pick a person</p>
        }
        @case ('loading') {
          <p>loading profile</p>
        }
        @case ('error') {
          <p>profile error: {{ profileError() }}</p>
          <button type="button" data-testid="retry-profile" (click)="loadProfile()">retry</button>
        }
        @case ('ready') {
          <label>
            name
            <input
              data-testid="name"
              [value]="name()"
              [disabled]="saving()"
              (input)="edit('name', $any($event.target).value)"
            />
          </label>
          <p data-testid="name-message">{{ nameMessage() }}</p>
          <label>
            email
            <input
              data-testid="email"
              [value]="email()"
              [disabled]="saving()"
              (input)="edit('email', $any($event.target).value)"
            />
          </label>
          <p data-testid="email-message">{{ emailMessage() }}</p>
          <p data-testid="changes">{{ dirty() ? 'unsaved changes' : 'no unsaved changes' }}</p>
          <button type="button" data-testid="save" [disabled]="!canSave()" (click)="save()">save</button>
          <button type="button" data-testid="reset" [disabled]="saving()" (click)="reset()">reset</button>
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
  private peopleToken = 0;

  protected readonly pickedId = signal<number | null>(null);
  protected readonly phase = signal<'none' | 'loading' | 'error' | 'ready'>('none');
  protected readonly profileError = signal('');
  private profileToken = 0;

  protected readonly base = signal<Profile>({ id: 0, name: '', email: '' });
  protected readonly name = signal('');
  protected readonly email = signal('');
  protected readonly serverErrors = signal<FieldErrors>({});
  protected readonly saving = signal(false);
  protected readonly status = signal('');

  protected readonly nameMessage = computed(
    () => this.serverErrors().name ?? (this.name().trim() === '' ? 'name is required' : ''),
  );
  protected readonly emailMessage = computed(() => {
    const server = this.serverErrors().email;
    if (server) return server;
    const v = this.email();
    if (v.trim() === '') return 'email is required';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'email is not valid';
  });
  protected readonly dirty = computed(
    () => this.name() !== this.base().name || this.email() !== this.base().email,
  );
  protected readonly canSave = computed(
    () => !this.nameMessage() && !this.emailMessage() && this.dirty() && !this.saving(),
  );

  constructor() {
    this.loadPeople();
  }

  protected loadPeople(): void {
    const token = ++this.peopleToken;
    this.peopleError.set(null);
    this.refreshError.set(null);
    fetchPeople().then(
      (list) => {
        if (token !== this.peopleToken) return;
        this.people.set(list);
      },
      (e: unknown) => {
        if (token !== this.peopleToken) return;
        if (this.people() === null) this.peopleError.set(messageOf(e));
        else this.refreshError.set(messageOf(e));
      },
    );
  }

  protected pick(id: number): void {
    this.pickedId.set(id);
    this.loadProfile();
  }

  protected loadProfile(): void {
    const id = this.pickedId();
    if (id === null) return;
    const token = ++this.profileToken;
    this.phase.set('loading');
    this.saving.set(false);
    this.status.set('');
    this.serverErrors.set({});
    fetchPerson(id).then(
      (p) => {
        if (token !== this.profileToken) return;
        this.base.set(p);
        this.name.set(p.name);
        this.email.set(p.email);
        this.phase.set('ready');
      },
      (e: unknown) => {
        if (token !== this.profileToken) return;
        this.profileError.set(messageOf(e));
        this.phase.set('error');
      },
    );
  }

  protected edit(field: Field, value: string): void {
    (field === 'name' ? this.name : this.email).set(value);
    this.serverErrors.update((s) => ({ ...s, [field]: undefined }));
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
    const token = this.profileToken;
    this.saving.set(true);
    this.status.set('saving');
    savePerson(id, this.name(), this.email()).then(
      (r) => {
        if (r.ok) this.loadPeople();
        if (token !== this.profileToken) return;
        this.saving.set(false);
        if (r.ok) {
          this.base.set(r.person);
          this.name.set(r.person.name);
          this.email.set(r.person.email);
          this.serverErrors.set({});
          this.status.set('saved');
        } else {
          this.serverErrors.set(r.errors);
          this.status.set('please fix the marked fields');
        }
      },
      (e: unknown) => {
        if (token !== this.profileToken) return;
        this.saving.set(false);
        this.status.set('could not save: ' + messageOf(e));
      },
    );
  }
}
