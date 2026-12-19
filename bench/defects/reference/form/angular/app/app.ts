// The reference profile form in Angular 22: signals, and a Signal Form for the fields, their checks and their
// disabled state. Each pick of a person is counted, and every answer that belongs to a pick (the profile, a save) is
// dropped when another pick has come since. The form keeps the profile as last loaded or saved (`base`) apart from
// what is typed (`model`), and everything else is worked out from those two and the server's messages. The list is
// state of its own: reading it never touches the form.
import { Component, computed, signal } from '@angular/core';
import { FormField, disabled, form, validate } from '@angular/forms/signals';
import { type FieldErrors, type Person, type Profile, fetchPeople, fetchPerson, savePerson } from '../api.js';

type Field = 'name' | 'email';
type Fields = Record<Field, string>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const fieldsOf = (profile: Profile): Fields => ({ name: profile.name, email: profile.email });

@Component({
  selector: 'app-root',
  imports: [FormField],
  template: `
    <section data-testid="people">
      <button data-testid="refresh" (click)="readPeople()">refresh</button>
      @switch (first()) {
        @case ('loading') {
          <p>loading people</p>
        }
        @case ('failed') {
          <p>
            people error: {{ firstMessage() }}
            <button data-testid="retry-people" (click)="readPeople()">retry</button>
          </p>
        }
        @default {
          <ul>
            @for (person of people(); track person.id) {
              <li
                data-testid="person"
                [attr.aria-current]="person.id === picked() ? 'true' : null"
                (click)="pick(person.id)"
              >
                {{ person.name }}
              </li>
            }
          </ul>
        }
      }
      @if (refreshError()) {
        <p>{{ refreshError() }}</p>
      }
    </section>
    <section data-testid="profile">
      @switch (profileState()) {
        @case ('none') {
          <p>pick a person</p>
        }
        @case ('loading') {
          <p>loading profile</p>
        }
        @case ('failed') {
          <p>
            profile error: {{ profileMessage() }}
            <button data-testid="retry-profile" (click)="pick(picked()!)">retry</button>
          </p>
        }
        @default {
          <form (submit)="save($event)">
            <label>Name <input data-testid="name" [formField]="profile.name" (input)="edited('name')" /></label>
            <p data-testid="name-message">{{ messages().name }}</p>
            <label>Email <input data-testid="email" [formField]="profile.email" (input)="edited('email')" /></label>
            <p data-testid="email-message">{{ messages().email }}</p>
            <p data-testid="changes">{{ unsaved() ? 'unsaved changes' : 'no unsaved changes' }}</p>
            <button data-testid="save" type="submit" [disabled]="!canSave()">Save</button>
            <button data-testid="reset" type="button" [disabled]="saving()" (click)="reset()">Reset</button>
            <p data-testid="status">{{ saving() ? 'saving' : status() }}</p>
          </form>
        }
      }
    </section>
  `,
})
export class App {
  // The list
  protected readonly people = signal<Person[]>([]);
  protected readonly first = signal<'loading' | 'failed' | 'done'>('loading');
  protected readonly firstMessage = signal('');
  protected readonly refreshError = signal('');
  /** the reads of the list asked, and the newest one answered */
  private reads = 0;
  private answered = 0;

  // The person picked and the profile's state
  protected readonly picked = signal<number | null>(null);
  protected readonly profileState = signal<'none' | 'loading' | 'failed' | 'ready'>('none');
  protected readonly profileMessage = signal('');
  /** the picks made: an answer for an older one is dropped */
  private picks = 0;

  // The form of the profile shown
  /** the profile as last loaded or saved */
  private readonly base = signal<Fields>({ name: '', email: '' });
  private readonly model = signal<Fields>({ name: '', email: '' });
  /** the server's messages, each until its field is edited */
  private readonly server = signal<FieldErrors>({});
  protected readonly saving = signal(false);
  /** what the status reads when no save is in the air */
  protected readonly status = signal('');
  protected readonly profile = form(this.model, (path) => {
    validate(path.name, ({ value }) =>
      value().trim() === '' ? { kind: 'required', message: 'name is required' } : undefined,
    );
    validate(path.email, ({ value }) =>
      value().trim() === ''
        ? { kind: 'required', message: 'email is required' }
        : EMAIL.test(value())
          ? undefined
          : { kind: 'email', message: 'email is not valid' },
    );
    disabled(path.name, () => this.saving());
    disabled(path.email, () => this.saving());
  });

  /** what each field's message element shows: the server's message in place of the field's own */
  protected readonly messages = computed(() => ({
    name: this.server().name ?? this.profile.name().errors()[0]?.message ?? '',
    email: this.server().email ?? this.profile.email().errors()[0]?.message ?? '',
  }));
  protected readonly unsaved = computed(
    () => this.model().name !== this.base().name || this.model().email !== this.base().email,
  );
  protected readonly canSave = computed(
    () => !this.saving() && this.unsaved() && this.messages().name === '' && this.messages().email === '',
  );

  constructor() {
    this.readPeople();
  }

  /** Asks for the list; its rows stay until the answer arrives */
  protected readPeople(): void {
    this.refreshError.set('');
    if (this.first() === 'failed') this.first.set('loading');
    const mine = ++this.reads;
    fetchPeople().then(
      (people) => {
        if (mine < this.answered) return;
        this.answered = mine;
        this.people.set(people);
        this.first.set('done');
        this.refreshError.set('');
      },
      (thrown: Error) => {
        if (mine < this.answered) return;
        if (this.first() === 'done') this.refreshError.set(`could not refresh: ${thrown.message}`);
        else {
          this.first.set('failed');
          this.firstMessage.set(thrown.message);
        }
      },
    );
  }

  protected pick(id: number): void {
    const mine = ++this.picks;
    this.picked.set(id);
    this.profileState.set('loading');
    fetchPerson(id).then(
      (profile) => {
        if (mine !== this.picks) return;
        const fields = fieldsOf(profile);
        this.base.set(fields);
        this.model.set(fields);
        this.server.set({});
        this.saving.set(false);
        this.status.set('');
        this.profileState.set('ready');
      },
      (thrown: Error) => {
        if (mine !== this.picks) return;
        this.profileMessage.set(thrown.message);
        this.profileState.set('failed');
      },
    );
  }

  /** A field was edited: its server message and the status go */
  protected edited(field: Field): void {
    this.server.update((server) => ({ ...server, [field]: undefined }));
    this.status.set('');
  }

  protected reset(): void {
    this.model.set(this.base());
    this.server.set({});
    this.status.set('');
  }

  protected save(event: Event): void {
    event.preventDefault();
    const id = this.picked();
    if (!this.canSave() || id === null) return;
    const mine = this.picks;
    const { name, email } = this.model();
    this.saving.set(true);
    this.status.set('');
    savePerson(id, name, email).then(
      (result) => {
        // the list is read again after every save the server took, whoever is picked now
        if (result.ok) this.readPeople();
        if (mine !== this.picks) return;
        this.saving.set(false);
        if (result.ok) {
          const saved = fieldsOf(result.person);
          this.base.set(saved);
          this.model.set(saved);
          this.server.set({});
          this.status.set('saved');
        } else {
          this.server.set(result.errors);
          this.status.set('please fix the marked fields');
        }
      },
      (thrown: Error) => {
        if (mine !== this.picks) return;
        this.saving.set(false);
        this.status.set(`could not save: ${thrown.message}`);
      },
    );
  }
}
