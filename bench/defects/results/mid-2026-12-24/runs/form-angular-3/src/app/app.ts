import { Component, computed, inject, signal } from '@angular/core';
import { fetchPerson } from '../api.js';
import { errorMessage } from './error-message';
import { PeopleStore } from './people-store';
import { ProfileEditor } from './profile-editor';
import { ProfileForm } from './profile-form';
import { SavesInAir } from './saves-in-air';

type ProfileState =
  | { kind: 'none' }
  | { kind: 'loading'; id: number }
  | { kind: 'error'; id: number; message: string }
  | { kind: 'ready'; id: number; editor: ProfileEditor };

@Component({
  selector: 'app-root',
  imports: [ProfileForm],
  template: `
    <main>
      <h1>Profiles</h1>

      <section data-testid="people" aria-labelledby="people-heading">
        <h2 id="people-heading">People</h2>
        @if (store.people(); as people) {
          <button type="button" data-testid="refresh" (click)="store.load()">Refresh</button>
          @if (store.error(); as error) {
            <p role="alert">could not refresh: {{ error }}</p>
          }
          <ul>
            @for (person of people; track person.id) {
              <li>
                <button
                  type="button"
                  data-testid="person"
                  [attr.aria-current]="person.id === pickedId() ? 'true' : null"
                  (click)="pick(person.id)"
                >
                  {{ person.name }}
                </button>
              </li>
            }
          </ul>
        } @else if (store.error(); as error) {
          <p role="alert">people error: {{ error }}</p>
          <button type="button" data-testid="retry-people" (click)="store.load()">Retry</button>
        } @else {
          <p>loading people</p>
        }
      </section>

      <section data-testid="profile" aria-labelledby="profile-heading">
        <h2 id="profile-heading">Profile</h2>
        @let current = profile();
        @switch (current.kind) {
          @case ('none') {
            <p>pick a person</p>
          }
          @case ('loading') {
            <p>loading profile</p>
          }
          @case ('error') {
            <p role="alert">profile error: {{ current.message }}</p>
            <button type="button" data-testid="retry-profile" (click)="load(current.id)">Retry</button>
          }
          @case ('ready') {
            <app-profile-form [editor]="current.editor" />
          }
        }
        <p role="status" data-testid="status">{{ status() }}</p>
      </section>
    </main>
  `,
  styles: `
    [aria-current='true'] {
      font-weight: bold;
    }
  `,
})
export class App {
  protected readonly store = inject(PeopleStore);
  protected readonly profile = signal<ProfileState>({ kind: 'none' });
  protected readonly pickedId = computed(() => {
    const current = this.profile();
    return current.kind === 'none' ? null : current.id;
  });
  protected readonly status = computed(() => {
    const current = this.profile();
    return current.kind === 'ready' ? current.editor.status() : '';
  });
  private readonly saves = inject(SavesInAir);
  private latest = 0;

  constructor() {
    void this.store.load();
  }

  protected pick(id: number): void {
    // Clicking the row already picked keeps what is typed.
    if (id !== this.pickedId() || this.profile().kind === 'error') void this.load(id);
  }

  protected async load(id: number): Promise<void> {
    const request = ++this.latest;
    this.profile.set({ kind: 'loading', id });
    try {
      const person = await fetchPerson(id);
      if (request !== this.latest) return;
      const editor = new ProfileEditor(person, this.saves, () => void this.store.load());
      this.profile.set({ kind: 'ready', id, editor });
    } catch (error) {
      if (request !== this.latest) return;
      this.profile.set({ kind: 'error', id, message: errorMessage(error) });
    }
  }
}
