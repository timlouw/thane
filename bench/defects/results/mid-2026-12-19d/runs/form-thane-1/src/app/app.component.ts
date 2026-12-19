import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

type Person = { id: number; name: string };
type Profile = { id: number; name: string; email: string };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const emailOk = (v: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export const App = defineComponent(() => {
  // people
  const people = signal<Person[] | undefined>(undefined);
  const peopleError = signal('');
  const refreshError = signal('');
  const peopleLoading = signal(true);
  let peopleToken = 0;

  const loadPeople = action(async () => {
    const token = ++peopleToken;
    const first = people() === undefined;
    refreshError('');
    if (first) {
      peopleLoading(true);
      peopleError('');
    }
    try {
      const list = await fetchPeople();
      if (token !== peopleToken) return;
      people(list);
      peopleError('');
      peopleLoading(false);
    } catch (e) {
      if (token !== peopleToken) return;
      if (first) {
        peopleError(message(e));
        peopleLoading(false);
      } else {
        refreshError(message(e));
      }
    }
  });

  // profile
  const selected = signal<number | undefined>(undefined);
  const phase = signal<'idle' | 'loading' | 'error' | 'ready'>('idle');
  const profileError = signal('');
  const loaded = signal<Profile>({ id: 0, name: '', email: '' });
  const name = signal('');
  const email = signal('');
  const nameServer = signal('');
  const emailServer = signal('');
  const saving = signal(false);
  const status = signal('');
  let profileToken = 0;

  const loadProfile = action(async (id: number) => {
    const token = ++profileToken;
    selected(id);
    phase('loading');
    saving(false);
    status('');
    nameServer('');
    emailServer('');
    try {
      const p = await fetchPerson(id);
      if (token !== profileToken) return;
      loaded(p);
      name(p.name);
      email(p.email);
      phase('ready');
    } catch (e) {
      if (token !== profileToken) return;
      profileError(message(e));
      phase('error');
    }
  });

  const nameMessage = computed(() =>
    nameServer() !== '' ? nameServer() : name().trim() === '' ? 'name is required' : '',
  );
  const emailMessage = computed(() =>
    emailServer() !== ''
      ? emailServer()
      : email().trim() === ''
        ? 'email is required'
        : emailOk(email())
          ? ''
          : 'email is not valid',
  );
  const changed = computed(() => name() !== loaded().name || email() !== loaded().email);
  const canSave = computed(
    () => nameMessage() === '' && emailMessage() === '' && changed() && !saving(),
  );

  const editName = (value: string) => {
    name(value);
    nameServer('');
    status('');
  };
  const editEmail = (value: string) => {
    email(value);
    emailServer('');
    status('');
  };
  const reset = () => {
    name(loaded().name);
    email(loaded().email);
    nameServer('');
    emailServer('');
    status('');
  };

  const save = action(async () => {
    const token = profileToken;
    const id = loaded().id;
    saving(true);
    status('saving');
    let result;
    try {
      result = await savePerson(id, name(), email());
    } catch (e) {
      if (token === profileToken) {
        saving(false);
        status(`could not save: ${message(e)}`);
      }
      return;
    }
    if (result.ok) loadPeople();
    if (token !== profileToken) return;
    saving(false);
    if (result.ok) {
      loaded(result.person);
      name(result.person.name);
      email(result.person.email);
      status('saved');
    } else {
      nameServer(result.errors.name ?? '');
      emailServer(result.errors.email ?? '');
      status('please fix the marked fields');
    }
  });

  loadPeople();

  return html`
    <section data-testid="people">
      ${when(
        peopleLoading(),
        html`<p>loading people</p>`,
        when(
          peopleError() !== '',
          html`<p>people error: ${peopleError()}</p>
            <button data-testid="retry-people" @click=${loadPeople()}>retry</button>`,
          html`<button data-testid="refresh" @click=${loadPeople()}>refresh</button>
            ${when(refreshError() !== '', html`<p>could not refresh: ${refreshError()}</p>`)}
            <ul>
              ${repeat(
                people() ?? [],
                (person) => html`<li
                  data-testid="person"
                  aria-current=${selected() === person.id ? 'true' : null}
                  @click=${loadProfile(person.id)}
                >
                  ${person.name}
                </li>`,
                { key: 'id' },
              )}
            </ul>`,
        ),
      )}
    </section>
    <section data-testid="profile">
      ${when(
        phase() === 'idle',
        html`<p>pick a person</p>`,
        when(
          phase() === 'loading',
          html`<p>loading profile</p>`,
          when(
            phase() === 'error',
            html`<p>profile error: ${profileError()}</p>
              <button data-testid="retry-profile" @click=${loadProfile(selected() ?? 0)}>retry</button>`,
            html`<form @submit.prevent=${save()}>
              <input
                data-testid="name"
                value=${name()}
                disabled=${saving()}
                @input=${(e: Event) => editName((e.currentTarget as HTMLInputElement).value)}
              />
              <span data-testid="name-message">${nameMessage()}</span>
              <input
                data-testid="email"
                value=${email()}
                disabled=${saving()}
                @input=${(e: Event) => editEmail((e.currentTarget as HTMLInputElement).value)}
              />
              <span data-testid="email-message">${emailMessage()}</span>
              <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
              <button type="button" data-testid="save" disabled=${!canSave()} @click=${save()}>save</button>
              <button type="button" data-testid="reset" disabled=${saving()} @click=${reset}>reset</button>
              <p data-testid="status">${status()}</p>
            </form>`,
          ),
        ),
      )}
    </section>
  `;
});
