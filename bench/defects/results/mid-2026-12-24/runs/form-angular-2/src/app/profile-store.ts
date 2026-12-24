import { Injectable, computed, signal } from '@angular/core';
import { fetchPerson } from '../api.js';
import type { FieldErrors, Profile } from '../api.js';

/** The person picked and the state of their form. Picking someone starts all of it afresh. */
@Injectable()
export class ProfileStore {
  readonly pickedId = signal<number | null>(null);
  /** counts the picks, so that an answer can tell whether it is still wanted */
  readonly visit = signal(0);
  /** the profile as last loaded or saved; null until it is loaded */
  readonly saved = signal<Profile | null>(null);
  /** what the fields hold */
  readonly draft = signal({ name: '', email: '' });
  readonly loadError = signal<string | null>(null);
  readonly serverErrors = signal<FieldErrors>({});
  readonly status = signal('');

  readonly saving = computed(() => this.status() === 'saving');
  readonly changed = computed(() => {
    const saved = this.saved();
    const draft = this.draft();
    return saved !== null && (draft.name !== saved.name || draft.email !== saved.email);
  });

  private request = 0;

  pick(id: number): void {
    if (id === this.pickedId()) return;
    this.pickedId.set(id);
    this.visit.update((visit) => visit + 1);
    this.saved.set(null);
    this.draft.set({ name: '', email: '' });
    this.serverErrors.set({});
    this.status.set('');
    void this.load(id);
  }

  async load(id: number): Promise<void> {
    const request = ++this.request;
    this.loadError.set(null);
    try {
      const profile = await fetchPerson(id);
      if (request === this.request) this.show(profile);
    } catch (error) {
      if (request === this.request) this.loadError.set((error as Error).message);
    }
  }

  retry(): void {
    const id = this.pickedId();
    if (id !== null) void this.load(id);
  }

  /** makes this the profile as last loaded or saved, and puts it in the fields */
  show(profile: Profile): void {
    this.saved.set(profile);
    this.reset();
  }

  reset(): void {
    const saved = this.saved();
    if (!saved) return;
    this.draft.set({ name: saved.name, email: saved.email });
    this.serverErrors.set({});
    this.status.set('');
  }
}
