import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { disabled, form, FormField, validate } from '@angular/forms/signals';
import { FieldErrors, Profile } from '../api.js';
import { messageOf, PeopleStore } from './people-store';

type Field = keyof FieldErrors;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const nameProblem = (name: string): string => (name.trim() ? '' : 'name is required');

const emailProblem = (email: string): string => {
  if (!email.trim()) return 'email is required';
  return EMAIL.test(email) ? '' : 'email is not valid';
};

const errorFor = (message: string) => (message ? { kind: 'invalid', message } : undefined);

/**
 * The form of one loaded profile. It is destroyed when another person is picked, so a save that
 * answers afterwards changes nothing on the page.
 */
@Component({
  selector: 'app-profile-form',
  imports: [FormField],
  template: `
    <form novalidate (submit)="save($event)">
      <p>
        <label for="name">Name</label>
        <input
          id="name"
          type="text"
          data-testid="name"
          aria-describedby="name-message"
          [attr.aria-invalid]="!!nameMessage()"
          [formField]="fields.name"
          (input)="edited('name')"
        />
        <span id="name-message" class="message" data-testid="name-message" aria-live="polite">{{
          nameMessage()
        }}</span>
      </p>
      <p>
        <label for="email">Email</label>
        <input
          id="email"
          type="text"
          inputmode="email"
          data-testid="email"
          aria-describedby="email-message"
          [attr.aria-invalid]="!!emailMessage()"
          [formField]="fields.email"
          (input)="edited('email')"
        />
        <span id="email-message" class="message" data-testid="email-message" aria-live="polite">{{
          emailMessage()
        }}</span>
      </p>
      <p data-testid="changes">{{ changed() ? 'unsaved changes' : 'no unsaved changes' }}</p>
      <button type="submit" data-testid="save" [disabled]="!canSave()">Save</button>
      <button type="button" data-testid="reset" [disabled]="saving()" (click)="reset()">Reset</button>
      <p data-testid="status" role="status">{{ status() }}</p>
    </form>
  `,
  styles: `
    .message {
      display: block;
      color: #a40000;
    }
  `,
})
export class ProfileForm {
  readonly profile = input.required<Profile>();

  private readonly store = inject(PeopleStore);
  /** the profile as last loaded or saved */
  private readonly saved = linkedSignal(() => this.profile());
  private readonly model = linkedSignal(() => {
    const { name, email } = this.profile();
    return { name, email };
  });
  private readonly serverErrors = signal<FieldErrors>({});

  protected readonly saving = signal(false);
  protected readonly status = signal('');

  protected readonly fields = form(this.model, (path) => {
    disabled(path.name, () => this.saving());
    disabled(path.email, () => this.saving());
    validate(path.name, ({ value }) =>
      errorFor(this.serverErrors().name || nameProblem(value())),
    );
    validate(path.email, ({ value }) =>
      errorFor(this.serverErrors().email || emailProblem(value())),
    );
  });

  protected readonly nameMessage = computed(() => this.fields.name().errors()[0]?.message ?? '');
  protected readonly emailMessage = computed(() => this.fields.email().errors()[0]?.message ?? '');
  protected readonly changed = computed(
    () => this.model().name !== this.saved().name || this.model().email !== this.saved().email,
  );
  protected readonly canSave = computed(
    () =>
      !this.nameMessage() &&
      !this.emailMessage() &&
      this.changed() &&
      !this.store.isSaving(this.profile().id),
  );

  protected edited(field: Field): void {
    this.serverErrors.update((errors) => ({ ...errors, [field]: undefined }));
    this.status.set('');
  }

  protected reset(): void {
    const { name, email } = this.saved();
    this.model.set({ name, email });
    this.serverErrors.set({});
    this.status.set('');
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave()) return;
    const { name, email } = this.model();
    this.saving.set(true);
    this.status.set('saving');
    try {
      const result = await this.store.save(this.profile().id, name, email);
      if (result.ok) {
        this.saved.set(result.person);
        this.model.set({ name: result.person.name, email: result.person.email });
        this.status.set('saved');
      } else {
        this.serverErrors.set(result.errors);
        this.status.set('please fix the marked fields');
      }
    } catch (error) {
      this.status.set(`could not save: ${messageOf(error)}`);
    } finally {
      this.saving.set(false);
    }
  }
}
