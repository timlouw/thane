import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

type Person = { id: number; name: string };
type Profile = { id: number; name: string; email: string };

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const App = defineComponent(() => {
  const people = signal<Person[]>([]);
  const peopleReady = signal(false);
  const peopleError = signal('');
  const refreshError = signal('');
  const selected = signal<number | null>(null);
  const profileState = signal<'none' | 'loading' | 'error' | 'ready'>('none');
  const profileError = signal('');
  const base = signal<Profile>({ id: 0, name: '', email: '' });
  const name = signal('');
  const email = signal('');
  const serverName = signal('');
  const serverEmail = signal('');
  const saving = signal(false);
  const status = signal('');

  let peopleSeq = 0;
  let gen = 0;

  const nameMessage = computed(() => {
    if (serverName() !== '') return serverName();
    return name().trim() === '' ? 'name is required' : '';
  });
  const emailMessage = computed(() => {
    if (serverEmail() !== '') return serverEmail();
    if (email().trim() === '') return 'email is required';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email()) ? '' : 'email is not valid';
  });
  const changed = computed(() => name() !== base().name || email() !== base().email);
  const canSave = computed(
    () => nameMessage() === '' && emailMessage() === '' && changed() && !saving(),
  );
  const unsaved = computed(() => (changed() ? 'unsaved changes' : 'no unsaved changes'));
  const showLoadingPeople = computed(() => !peopleReady() && peopleError() === '');
  const showPeopleError = computed(() => !peopleReady() && peopleError() !== '');
  const showRefreshError = computed(() => refreshError() !== '');
  const showNone = computed(() => profileState() === 'none');
  const showLoadingProfile = computed(() => profileState() === 'loading');
  const showProfileError = computed(() => profileState() === 'error');
  const showForm = computed(() => profileState() === 'ready');

  const loadPeople = action(async () => {
    const seq = ++peopleSeq;
    refreshError('');
    if (!peopleReady()) peopleError('');
    try {
      const list = await fetchPeople();
      if (seq !== peopleSeq) return;
      people(list);
      peopleReady(true);
      peopleError('');
    } catch (error) {
      if (seq !== peopleSeq) return;
      if (peopleReady()) refreshError(message(error));
      else peopleError(message(error));
    }
  });

  const loadProfile = action(async (id: number) => {
    const mine = ++gen;
    selected(id);
    profileState('loading');
    saving(false);
    status('');
    try {
      const person = await fetchPerson(id);
      if (mine !== gen) return;
      base(person);
      name(person.name);
      email(person.email);
      serverName('');
      serverEmail('');
      profileState('ready');
    } catch (error) {
      if (mine !== gen) return;
      profileError(message(error));
      profileState('error');
    }
  });

  const retryProfile = action(async () => {
    const id = selected();
    if (id !== null) await loadProfile(id);
  });

  const save = action(async () => {
    const mine = gen;
    const id = base().id;
    saving(true);
    status('saving');
    try {
      const result = await savePerson(id, name(), email());
      if (result.ok) {
        if (mine === gen) {
          base(result.person);
          name(result.person.name);
          email(result.person.email);
          serverName('');
          serverEmail('');
          saving(false);
          status('saved');
        }
        loadPeople();
      } else if (mine === gen) {
        serverName(result.errors.name ?? '');
        serverEmail(result.errors.email ?? '');
        saving(false);
        status('please fix the marked fields');
      }
    } catch (error) {
      if (mine === gen) {
        saving(false);
        status(`could not save: ${message(error)}`);
      }
    }
  });

  const editName = (e: Event) => {
    name((e.target as HTMLInputElement).value);
    serverName('');
    status('');
  };
  const editEmail = (e: Event) => {
    email((e.target as HTMLInputElement).value);
    serverEmail('');
    status('');
  };
  const reset = () => {
    name(base().name);
    email(base().email);
    serverName('');
    serverEmail('');
    status('');
  };

  return {
    template: html`
      <section data-testid="people">
        ${when(showLoadingPeople(), html`<p>loading people</p>`)}
        ${when(
          showPeopleError(),
          html`<p>people error: ${peopleError()}</p>
            <button data-testid="retry-people" @click=${loadPeople()}>retry</button>`,
        )}
        <button data-testid="refresh" @click=${loadPeople()}>refresh</button>
        ${when(showRefreshError(), html`<p>could not refresh: ${refreshError()}</p>`)}
        <ul>
          ${repeat(
            people(),
            (p) => html`<li
              data-testid="person"
              aria-current=${selected() === p.id ? 'true' : null}
              @click=${loadProfile(p.id)}
            >
              ${p.name}
            </li>`,
            { key: 'id' },
          )}
        </ul>
      </section>
      <section data-testid="profile">
        ${when(showNone(), html`<p>pick a person</p>`)}
        ${when(showLoadingProfile(), html`<p>loading profile</p>`)}
        ${when(
          showProfileError(),
          html`<p>profile error: ${profileError()}</p>
            <button data-testid="retry-profile" @click=${retryProfile()}>retry</button>`,
        )}
        ${when(
          showForm(),
          html`<div>
            <input data-testid="name" value=${name()} disabled=${saving()} @input=${editName} />
            <span data-testid="name-message">${nameMessage()}</span>
            <input data-testid="email" value=${email()} disabled=${saving()} @input=${editEmail} />
            <span data-testid="email-message">${emailMessage()}</span>
            <p data-testid="changes">${unsaved()}</p>
            <button data-testid="save" disabled=${!canSave()} @click=${save()}>save</button>
            <button data-testid="reset" disabled=${saving()} @click=${reset}>reset</button>
            <p data-testid="status">${status()}</p>
          </div>`,
        )}
      </section>
    `,
    onMount: () => {
      loadPeople();
    },
  };
});
