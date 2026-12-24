import { Component, inject, signal } from '@angular/core';
import { fetchPerson, Profile } from '../api.js';
import { messageOf, PeopleStore } from './people-store';
import { ProfileForm } from './profile-form';

type ProfileState =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; profile: Profile };

@Component({
  selector: 'app-root',
  imports: [ProfileForm],
  template: `
    <main>
      <h1>Profiles</h1>
      <section data-testid="people" aria-label="People">
        @if (store.people(); as people) {
          <ul>
            @for (person of people; track person.id) {
              <li>
                <button
                  type="button"
                  data-testid="person"
                  [attr.aria-current]="person.id === picked() ? 'true' : null"
                  (click)="pick(person.id)"
                >
                  {{ person.name }}
                </button>
              </li>
            }
          </ul>
          <button type="button" data-testid="refresh" (click)="store.load()">Refresh</button>
          @if (store.refreshError(); as message) {
            <p role="alert">could not refresh: {{ message }}</p>
          }
        } @else if (store.loadError() !== null) {
          <p role="alert">people error: {{ store.loadError() }}</p>
          <button type="button" data-testid="retry-people" (click)="store.load()">Retry</button>
        } @else {
          <p>loading people</p>
        }
      </section>
      <section data-testid="profile" aria-label="Profile">
        @let current = state();
        @if (current.kind === 'ready') {
          <!-- tracked by the profile, so that each load gets a form of its own -->
          @for (profile of [current.profile]; track profile) {
            <app-profile-form [profile]="profile" />
          }
        } @else {
          @if (current.kind === 'none') {
            <p>pick a person</p>
          } @else if (current.kind === 'loading') {
            <p>loading profile</p>
          } @else {
            <p role="alert">profile error: {{ current.message }}</p>
            <button type="button" data-testid="retry-profile" (click)="retry()">Retry</button>
          }
          <p data-testid="status" role="status"></p>
        }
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
  protected readonly picked = signal<number | null>(null);
  protected readonly state = signal<ProfileState>({ kind: 'none' });
  private asked = 0;

  constructor() {
    void this.store.load();
  }

  protected pick(id: number): void {
    // Picking the person already picked keeps what is typed.
    if (id === this.picked()) return;
    this.picked.set(id);
    void this.loadProfile(id);
  }

  protected retry(): void {
    const id = this.picked();
    if (id !== null) void this.loadProfile(id);
  }

  private async loadProfile(id: number): Promise<void> {
    const request = ++this.asked;
    this.state.set({ kind: 'loading' });
    try {
      const profile = await fetchPerson(id);
      if (request === this.asked) this.state.set({ kind: 'ready', profile });
    } catch (error) {
      if (request === this.asked) this.state.set({ kind: 'error', message: messageOf(error) });
    }
  }
}
