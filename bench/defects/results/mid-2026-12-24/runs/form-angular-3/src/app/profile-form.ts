import { Component, input } from '@angular/core';
import type { ProfileEditor } from './profile-editor';

@Component({
  selector: 'app-profile-form',
  template: `
    <form novalidate (submit)="save($event)">
      <label for="name">Name</label>
      <input
        id="name"
        data-testid="name"
        type="text"
        autocomplete="off"
        aria-describedby="name-message"
        [attr.aria-invalid]="!!editor().nameMessage()"
        [value]="editor().name()"
        [disabled]="editor().saving()"
        (input)="edit('name', $event)"
      />
      <p id="name-message" class="message" data-testid="name-message" aria-live="polite">{{
        editor().nameMessage()
      }}</p>

      <label for="email">Email</label>
      <input
        id="email"
        data-testid="email"
        type="text"
        inputmode="email"
        autocomplete="off"
        aria-describedby="email-message"
        [attr.aria-invalid]="!!editor().emailMessage()"
        [value]="editor().email()"
        [disabled]="editor().saving()"
        (input)="edit('email', $event)"
      />
      <p id="email-message" class="message" data-testid="email-message" aria-live="polite">{{
        editor().emailMessage()
      }}</p>

      <p data-testid="changes">{{ editor().changed() ? 'unsaved changes' : 'no unsaved changes' }}</p>

      <button type="submit" data-testid="save" [disabled]="!editor().canSave()">Save</button>
      <button type="button" data-testid="reset" [disabled]="editor().saving()" (click)="editor().reset()">
        Reset
      </button>
    </form>
  `,
  styles: `
    label {
      display: block;
    }
    .message {
      color: #a30000;
      min-height: 1.2em;
      margin: 0.25rem 0 0.75rem;
    }
  `,
})
export class ProfileForm {
  readonly editor = input.required<ProfileEditor>();

  protected edit(field: 'name' | 'email', event: Event): void {
    this.editor().edit(field, (event.target as HTMLInputElement).value);
  }

  protected save(event: Event): void {
    event.preventDefault();
    void this.editor().save();
  }
}
