import { action, computed, defineComponent, html, linked, repeat, signal, when } from 'thane';
import { fetchPeople, fetchPerson, savePerson, type FieldErrors, type Profile } from '../api.js';

// A pick is a new object each time a person is picked, so identity tells one pick from the next.
type Choice = { id: number };
type Loaded = { key: Choice; ok: true; person: Profile } | { key: Choice; ok: false; message: string };
type Status = { key: Choice; text: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const App = defineComponent(() => {
  const people = computed(async () => fetchPeople());

  const pick = signal<Choice | null>(null);
  // Never throws: a failure is an answer for the pick it was asked for, so a late answer cannot show for another pick.
  const loaded = computed(async (): Promise<Loaded | null> => {
    const key = pick();
    if (key === null) return null;
    try {
      return { key, ok: true, person: await fetchPerson(key.id) };
    } catch (error) {
      return { key, ok: false, message: errorText(error) };
    }
  });
  const shown = computed(() => {
    const key = pick();
    const r = loaded();
    if (key === null || !r || r.key !== key || loaded.loading() || !r.ok) return undefined;
    return r.person;
  });
  const failure = computed(() => {
    const key = pick();
    const r = loaded();
    if (key === null || loaded.loading()) return undefined;
    // loaded never throws; this only shows a failure of the computed itself
    const thrown = loaded.error();
    if (thrown !== undefined) return errorText(thrown);
    if (!r || r.key !== key || r.ok) return undefined;
    return r.message;
  });
  const pending = computed(() => {
    const key = pick();
    const r = loaded();
    return key !== null && (!r || r.key !== key || loaded.loading());
  });
  const noneYet = computed(() => pick() === null);

  // The profile as last saved by the server for the current pick; overrides what was loaded.
  const saved = signal<{ key: Choice; person: Profile } | null>(null);
  const baseline = computed((): Profile | undefined => {
    const key = pick();
    if (key === null) return undefined;
    const s = saved();
    if (s !== null && s.key === key) return s.person;
    return shown();
  });

  const serverErrors = signal<FieldErrors>({});
  const status = signal<Status | null>(null);
  const inFlight = signal<Choice | null>(null);

  const name = linked(() => baseline()?.name ?? '');
  const email = linked(() => baseline()?.email ?? '');

  const busy = computed(() => {
    const key = pick();
    return key !== null && inFlight() === key;
  });
  const nameMessage = computed(() => serverErrors().name ?? (name().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(() => {
    const server = serverErrors().email;
    if (server !== undefined) return server;
    const text = email();
    if (text.trim() === '') return 'email is required';
    return EMAIL.test(text) ? '' : 'email is not valid';
  });
  const dirty = computed(() => {
    const b = baseline();
    return b !== undefined && (name() !== b.name || email() !== b.email);
  });
  const canSave = computed(
    () => baseline() !== undefined && nameMessage() === '' && emailMessage() === '' && dirty() && !busy(),
  );
  const statusText = computed(() => {
    const s = status();
    return s !== null && s.key === pick() ? s.text : '';
  });

  const choose = (id: number) => {
    pick({ id });
    serverErrors({});
  };

  const edited = (field: 'name' | 'email') => {
    const current = serverErrors();
    if (current[field] !== undefined) {
      const rest = { ...current };
      delete rest[field];
      serverErrors(rest);
    }
    status(null);
  };

  const reset = () => {
    const b = baseline();
    if (b === undefined) return;
    name(b.name);
    email(b.email);
    serverErrors({});
    status(null);
  };

  const save = action(async (key: Choice, typed: string, address: string) => {
    inFlight(key);
    status({ key, text: 'saving' });
    try {
      const answer = await savePerson(key.id, typed, address);
      if (inFlight() === key) inFlight(null);
      if (answer.ok) {
        if (pick() === key) {
          saved({ key, person: answer.person });
          serverErrors({});
          status({ key, text: 'saved' });
        }
        people.reload();
      } else if (pick() === key) {
        serverErrors(answer.errors);
        status({ key, text: 'please fix the marked fields' });
      }
    } catch (error) {
      if (inFlight() === key) inFlight(null);
      if (pick() === key) status({ key, text: `could not save: ${errorText(error)}` });
    }
  });

  const retryProfile = () => loaded.reload();

  const submit = () => {
    const key = pick();
    if (key === null || !canSave()) return;
    save(key, name(), email());
  };

  return {
    template: html`
      <main>
        <section data-testid="people">
          <h2>People</h2>
          ${when(
            people,
            (list) => html`
              <ul>
                ${repeat(
                  list,
                  (person) => html`
                    <li
                      data-testid="person"
                      aria-current=${pick()?.id === person.id ? 'true' : null}
                      @click=${() => choose(person.id)}
                    >
                      ${person.name}
                    </li>
                  `,
                  { key: 'id' },
                )}
              </ul>
              ${when(people.error(), (error) => html`<p>could not refresh: ${error.message}</p>`)}
            `,
            {
              loading: html`<p>loading people</p>`,
              failed: html`
                ${when(people.error(), (error) => html`<p>people error: ${error.message}</p>`)}
                <button data-testid="retry-people" @click=${people.reload()}>Retry</button>
              `,
            },
          )}
          <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
        </section>

        <section data-testid="profile">
          ${when(noneYet(), html`<p>pick a person</p>`)}
          ${when(pending(), html`<p>loading profile</p>`)}
          ${when(
            failure(),
            (message) => html`
              <p>profile error: ${message}</p>
              <button data-testid="retry-profile" @click=${retryProfile}>Retry</button>
            `,
          )}
          ${when(
            baseline(),
            (person) => html`
              <div data-person=${person.id}>
                <label>Name <input data-testid="name" bind:value=${name} @input=${() => edited('name')} disabled=${busy()} /></label>
                <span data-testid="name-message">${nameMessage()}</span>
                <label>Email <input data-testid="email" bind:value=${email} @input=${() => edited('email')} disabled=${busy()} /></label>
                <span data-testid="email-message">${emailMessage()}</span>
              </div>
            `,
          )}
          <p data-testid="changes">${dirty() ? 'unsaved changes' : 'no unsaved changes'}</p>
          <button data-testid="save" disabled=${!canSave()} @click=${submit}>Save</button>
          <button data-testid="reset" disabled=${baseline() === undefined || busy()} @click=${reset}>Reset</button>
          <p data-testid="status">${statusText()}</p>
        </section>
      </main>
    `,
  };
});
