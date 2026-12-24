import { Component, computed, inject, signal } from '@angular/core';
import { FormField, disabled, form, validate } from '@angular/forms/signals';
import type { FieldErrors, Profile } from '../api.js';
import { savePerson } from '../api.js';
import { PeopleStore } from './people-store';
import { ProfileStore } from './profile-store';

type Field = 'name' | 'email';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-root',
  imports: [FormField],
  providers: [ProfileStore],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly people = inject(PeopleStore);
  protected readonly profile = inject(ProfileStore);

  /** ids of the profiles with a save in the air, whichever form is shown */
  private readonly savesInAir = signal<ReadonlySet<number>>(new Set());

  protected readonly fields = form(this.profile.draft, (path) => {
    validate(path.name, ({ value }) =>
      value().trim() ? undefined : { kind: 'required', message: 'name is required' },
    );
    validate(path.email, ({ value }) => {
      if (!value().trim()) return { kind: 'required', message: 'email is required' };
      return EMAIL.test(value()) ? undefined : { kind: 'email', message: 'email is not valid' };
    });
    disabled(path.name, () => this.profile.saving());
    disabled(path.email, () => this.profile.saving());
  });

  protected readonly nameMessage = computed(
    () => this.profile.serverErrors().name ?? this.fields.name().errors()[0]?.message ?? '',
  );
  protected readonly emailMessage = computed(
    () => this.profile.serverErrors().email ?? this.fields.email().errors()[0]?.message ?? '',
  );

  protected readonly canSave = computed(() => {
    const saved = this.profile.saved();
    return (
      saved !== null &&
      !this.nameMessage() &&
      !this.emailMessage() &&
      this.profile.changed() &&
      !this.profile.saving() &&
      !this.savesInAir().has(saved.id)
    );
  });

  protected edited(field: Field): void {
    this.profile.serverErrors.update((errors: FieldErrors) => ({ ...errors, [field]: undefined }));
    this.profile.status.set('');
  }

  protected async save(): Promise<void> {
    const saved = this.profile.saved();
    if (!saved || !this.canSave()) return;
    const { id } = saved;
    const { name, email } = this.profile.draft();
    const visit = this.profile.visit();
    this.profile.serverErrors.set({});
    this.profile.status.set('saving');
    this.savesInAir.update((ids) => new Set(ids).add(id));

    let taken: Profile | null = null;
    let refused: FieldErrors | null = null;
    let failure = '';
    try {
      const result = await savePerson(id, name, email);
      if (result.ok) taken = result.person;
      else refused = result.errors;
    } catch (error) {
      failure = (error as Error).message;
    }

    this.savesInAir.update((ids) => new Set([...ids].filter((other) => other !== id)));
    if (taken) void this.people.load();
    // Another person was picked since: this answer is no longer about the form shown.
    if (visit !== this.profile.visit()) return;

    if (taken) {
      this.profile.show(taken);
      this.profile.status.set('saved');
    } else if (refused) {
      this.profile.serverErrors.set(refused);
      this.profile.status.set('please fix the marked fields');
    } else {
      this.profile.status.set(`could not save: ${failure}`);
    }
  }
}
