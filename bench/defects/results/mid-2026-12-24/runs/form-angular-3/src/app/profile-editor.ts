import { computed, signal } from '@angular/core';
import { savePerson, type FieldErrors, type Profile } from '../api.js';
import { errorMessage } from './error-message';
import type { SavesInAir } from './saves-in-air';

export type Field = 'name' | 'email';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkName(name: string): string {
  return name.trim() ? '' : 'name is required';
}

function checkEmail(email: string): string {
  if (!email.trim()) return 'email is required';
  return EMAIL.test(email) ? '' : 'email is not valid';
}

/**
 * The state of the form for one picked person. Each pick makes a new one, so a save that answers
 * after another person was picked only writes to an editor that is no longer shown.
 */
export class ProfileEditor {
  private readonly saved;
  private readonly serverErrors = signal<FieldErrors>({});
  private readonly inAir = signal(false);
  private readonly outcome = signal('');

  readonly name;
  readonly email;
  readonly saving = this.inAir.asReadonly();
  readonly status = computed(() => (this.inAir() ? 'saving' : this.outcome()));
  readonly nameMessage = computed(() => this.serverErrors().name || checkName(this.name()));
  readonly emailMessage = computed(() => this.serverErrors().email || checkEmail(this.email()));
  readonly changed = computed(
    () => this.name() !== this.saved().name || this.email() !== this.saved().email,
  );
  readonly canSave = computed(
    () =>
      !this.nameMessage() &&
      !this.emailMessage() &&
      this.changed() &&
      !this.saves.has(this.saved().id),
  );

  constructor(
    profile: Profile,
    private readonly saves: SavesInAir,
    private readonly onTaken: () => void,
  ) {
    this.saved = signal(profile);
    this.name = signal(profile.name);
    this.email = signal(profile.email);
  }

  edit(field: Field, value: string): void {
    this[field].set(value);
    this.serverErrors.update((errors) => ({ ...errors, [field]: undefined }));
    this.outcome.set('');
  }

  reset(): void {
    this.name.set(this.saved().name);
    this.email.set(this.saved().email);
    this.serverErrors.set({});
    this.outcome.set('');
  }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    const id = this.saved().id;
    this.saves.add(id);
    this.inAir.set(true);
    this.outcome.set('');
    try {
      const result = await savePerson(id, this.name(), this.email());
      if (result.ok) {
        this.saved.set(result.person);
        this.name.set(result.person.name);
        this.email.set(result.person.email);
        this.outcome.set('saved');
        this.onTaken();
      } else {
        this.serverErrors.set(result.errors);
        this.outcome.set('please fix the marked fields');
      }
    } catch (error) {
      this.outcome.set(`could not save: ${errorMessage(error)}`);
    } finally {
      this.inAir.set(false);
      this.saves.delete(id);
    }
  }
}
