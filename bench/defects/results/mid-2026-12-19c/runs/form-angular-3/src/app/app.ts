import { Component, computed, signal } from '@angular/core';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

type Person = { id: number; name: string };
type Fields = { name?: string; email?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-root',
  template: `
    <section data-testid="people">
      <h2>People</h2>
      @if (people() === null) {
        @if (peopleError() !== null) {
          <p>people error: {{ peopleError() }}</p>
          <button type="button" data-testid="retry-people" (click)="loadPeople()">Retry</button>
        } @else {
          <p>loading people</p>
        }
      } @else {
        @if (refreshError() !== null) {
          <p>could not refresh: {{ refreshError() }}</p>
        }
        <ul>
          @for (p of people(); track p.id) {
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
      <button type="button" data-testid="refresh" (click)="loadPeople()">Refresh</button>
    </section>

    <section data-testid="profile">
      <h2>Profile</h2>
      @if (pickedId() === null) {
        <p>pick a person</p>
      } @else if (loadState() === 'loading') {
        <p>loading profile</p>
      } @else if (loadState() === 'error') {
        <p>profile error: {{ loadError() }}</p>
        <button type="button" data-testid="retry-profile" (click)="loadProfile()">Retry</button>
      } @else {
        <div>
          <label for="name">Name</label>
          <input id="name" data-testid="name" type="text" [value]="name()" [disabled]="saving()"
            (input)="editName($event)" />
          <span data-testid="name-message">{{ nameMessage() }}</span>
        </div>
        <div>
          <label for="email">Email</label>
          <input id="email" data-testid="email" type="text" [value]="email()" [disabled]="saving()"
            (input)="editEmail($event)" />
          <span data-testid="email-message">{{ emailMessage() }}</span>
        </div>
        <p data-testid="changes">{{ dirty() ? 'unsaved changes' : 'no unsaved changes' }}</p>
        <button type="button" data-testid="save" [disabled]="!canSave()" (click)="save()">Save</button>
        <button type="button" data-testid="reset" [disabled]="saving()" (click)="reset()">Reset</button>
        <p data-testid="status">{{ status() }}</p>
      }
    </section>
  `,
})
export class App {
  protected readonly people = signal<Person[] | null>(null);
  protected readonly peopleError = signal<string | null>(null);
  protected readonly refreshError = signal<string | null>(null);
  private listSeq = 0;

  protected readonly pickedId = signal<number | null>(null);
  protected readonly loadState = signal<'loading' | 'error' | 'ready'>('loading');
  protected readonly loadError = signal('');
  private gen = 0;

  protected readonly name = signal('');
  protected readonly email = signal('');
  private readonly base = signal({ name: '', email: '' });
  private readonly serverErrors = signal<Fields>({});
  protected readonly saving = signal(false);
  protected readonly status = signal('');

  protected readonly nameMessage = computed(
    () => this.serverErrors().name ?? (this.name().trim() === '' ? 'name is required' : ''),
  );
  protected readonly emailMessage = computed(() => {
    const server = this.serverErrors().email;
    if (server) return server;
    const e = this.email();
    if (e.trim() === '') return 'email is required';
    return EMAIL.test(e) ? '' : 'email is not valid';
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
    const seq = ++this.listSeq;
    this.refreshError.set(null);
    this.peopleError.set(null);
    fetchPeople().then(
      (list) => {
        if (seq !== this.listSeq) return;
        this.people.set(list);
      },
      (e: unknown) => {
        if (seq !== this.listSeq) return;
        const msg = e instanceof Error ? e.message : String(e);
        if (this.people() === null) this.peopleError.set(msg);
        else this.refreshError.set(msg);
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
    const gen = ++this.gen;
    this.loadState.set('loading');
    this.saving.set(false);
    this.status.set('');
    this.serverErrors.set({});
    fetchPerson(id).then(
      (p) => {
        if (gen !== this.gen) return;
        this.base.set({ name: p.name, email: p.email });
        this.name.set(p.name);
        this.email.set(p.email);
        this.loadState.set('ready');
      },
      (e: unknown) => {
        if (gen !== this.gen) return;
        this.loadError.set(e instanceof Error ? e.message : String(e));
        this.loadState.set('error');
      },
    );
  }

  protected editName(ev: Event): void {
    this.name.set((ev.target as HTMLInputElement).value);
    this.serverErrors.update((s) => ({ ...s, name: undefined }));
    this.status.set('');
  }

  protected editEmail(ev: Event): void {
    this.email.set((ev.target as HTMLInputElement).value);
    this.serverErrors.update((s) => ({ ...s, email: undefined }));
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
    const gen = this.gen;
    this.saving.set(true);
    this.status.set('saving');
    savePerson(id, this.name(), this.email()).then(
      (r) => {
        if (r.ok) this.loadPeople();
        if (gen !== this.gen) return;
        this.saving.set(false);
        if (r.ok) {
          this.base.set({ name: r.person.name, email: r.person.email });
          this.name.set(r.person.name);
          this.email.set(r.person.email);
          this.serverErrors.set({});
          this.status.set('saved');
        } else {
          this.serverErrors.set({ name: r.errors.name, email: r.errors.email });
          this.status.set('please fix the marked fields');
        }
      },
      (e: unknown) => {
        if (gen !== this.gen) return;
        this.saving.set(false);
        this.status.set('could not save: ' + (e instanceof Error ? e.message : String(e)));
      },
    );
  }
}
