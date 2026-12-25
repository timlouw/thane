import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { fetchPerson, savePerson, type FieldErrors, type Profile } from '../api.js';
import { emailError, errorText, nameError } from './rules';

type Phase = 'idle' | 'loading' | 'error' | 'ready';

function inputValue(event: Event): string {
  return (event.target as HTMLInputElement).value;
}

/**
 * The profile of the person picked (`personId`). Only the last person picked may show: every answer is checked
 * against the generation it was asked in. Emits `saved` when the server took a save, so the list is asked again.
 */
@Component({
  selector: 'app-profile-form',
  template: `
    <section data-testid="profile" aria-labelledby="profile-heading">
      <h2 id="profile-heading">Profile</h2>
      @switch (phase()) {
        @case ('idle') {
          <p>pick a person</p>
        }
        @case ('loading') {
          <p>loading profile</p>
        }
        @case ('error') {
          <p role="alert">profile error: {{ failure() }}</p>
          <button type="button" data-testid="retry-profile" (click)="retry()">Retry</button>
        }
      }
      <form (submit)="$event.preventDefault(); save()">
        @if (phase() === 'ready') {
          <div>
            <label for="name-input">Name</label>
            <input
              id="name-input"
              data-testid="name"
              type="text"
              aria-describedby="name-message"
              [attr.aria-invalid]="nameMessage() ? 'true' : null"
              [value]="name()"
              [disabled]="saving()"
              (input)="editName($event)"
            />
            <p id="name-message" data-testid="name-message">{{ nameMessage() }}</p>
          </div>
          <div>
            <label for="email-input">Email</label>
            <input
              id="email-input"
              data-testid="email"
              type="text"
              aria-describedby="email-message"
              [attr.aria-invalid]="emailMessage() ? 'true' : null"
              [value]="email()"
              [disabled]="saving()"
              (input)="editEmail($event)"
            />
            <p id="email-message" data-testid="email-message">{{ emailMessage() }}</p>
          </div>
        }
        <p data-testid="changes">{{ dirty() ? 'unsaved changes' : 'no unsaved changes' }}</p>
        <div>
          <button type="submit" data-testid="save" [disabled]="!canSave()">Save</button>
          <button type="button" data-testid="reset" [disabled]="phase() !== 'ready' || saving()" (click)="reset()">Reset</button>
        </div>
        <p data-testid="status" role="status">{{ status() }}</p>
      </form>
    </section>
  `,
})
export class ProfileForm {
  readonly personId = input<number | null>(null);
  readonly saved = output<void>();

  protected readonly phase = signal<Phase>('idle');
  protected readonly failure = signal('');
  /** the profile as last loaded or saved */
  protected readonly baseline = signal<Profile | null>(null);
  protected readonly name = signal('');
  protected readonly email = signal('');
  /** the server's messages, each shown at its field until that field is edited */
  protected readonly serverErrors = signal<FieldErrors>({});
  protected readonly saving = signal(false);
  protected readonly status = signal('');

  protected readonly nameMessage = computed(() => this.serverErrors().name ?? nameError(this.name()));
  protected readonly emailMessage = computed(() => this.serverErrors().email ?? emailError(this.email()));
  protected readonly dirty = computed(() => {
    const base = this.baseline();
    return base !== null && (base.name !== this.name() || base.email !== this.email());
  });
  protected readonly canSave = computed(
    () =>
      this.phase() === 'ready' &&
      !this.saving() &&
      this.dirty() &&
      !this.nameMessage() &&
      !this.emailMessage(),
  );

  /** the person picked last, and the generation of that pick (or of its latest load) */
  private current: number | null = null;
  private generation = 0;

  constructor() {
    effect(() => {
      const id = this.personId();
      untracked(() => this.open(id));
    });
  }

  protected editName(event: Event): void {
    this.name.set(inputValue(event));
    this.serverErrors.update((errors) => ({ ...errors, name: undefined }));
    this.status.set('');
  }

  protected editEmail(event: Event): void {
    this.email.set(inputValue(event));
    this.serverErrors.update((errors) => ({ ...errors, email: undefined }));
    this.status.set('');
  }

  protected retry(): void {
    const id = this.current;
    if (this.phase() !== 'error' || id === null) return;
    this.generation++;
    this.load(id, this.generation);
  }

  protected reset(): void {
    const base = this.baseline();
    if (base === null || this.saving()) return;
    this.name.set(base.name);
    this.email.set(base.email);
    this.serverErrors.set({});
    this.status.set('');
  }

  protected save(): void {
    const id = this.current;
    if (id === null || !this.canSave()) return;
    const generation = this.generation;
    this.saving.set(true);
    this.status.set('saving');
    savePerson(id, this.name(), this.email()).then(
      (result) => {
        if (result.ok) {
          if (generation === this.generation) {
            this.baseline.set(result.person);
            this.name.set(result.person.name);
            this.email.set(result.person.email);
            this.serverErrors.set({});
            this.saving.set(false);
            this.status.set('saved');
          }
          this.saved.emit();
        } else if (generation === this.generation) {
          this.serverErrors.set(result.errors);
          this.saving.set(false);
          this.status.set('please fix the marked fields');
        }
      },
      (error: unknown) => {
        if (generation !== this.generation) return;
        this.saving.set(false);
        this.status.set(`could not save: ${errorText(error)}`);
      },
    );
  }

  private open(id: number | null): void {
    if (id === this.current) return;
    this.current = id;
    this.generation++;
    this.baseline.set(null);
    this.name.set('');
    this.email.set('');
    this.serverErrors.set({});
    this.saving.set(false);
    this.status.set('');
    this.failure.set('');
    if (id === null) {
      this.phase.set('idle');
      return;
    }
    this.load(id, this.generation);
  }

  private load(id: number, generation: number): void {
    this.phase.set('loading');
    fetchPerson(id).then(
      (profile) => {
        if (generation !== this.generation) return;
        this.baseline.set(profile);
        this.name.set(profile.name);
        this.email.set(profile.email);
        this.phase.set('ready');
      },
      (error: unknown) => {
        if (generation !== this.generation) return;
        this.failure.set(errorText(error));
        this.phase.set('error');
      },
    );
  }
}
