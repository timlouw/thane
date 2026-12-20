import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

type Person = { id: number; name: string };
type Profile = { id: number; name: string; email: string };

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const App = defineComponent(() => {
  const people = signal<Person[] | undefined>(undefined);
  const peopleError = signal('');
  const refreshError = signal('');
  const selected = signal<number | null>(null);
  const profile = signal<Profile | undefined>(undefined);
  const profileLoading = signal(false);
  const profileError = signal('');
  const name = signal('');
  const email = signal('');
  const serverName = signal('');
  const serverEmail = signal('');
  const saving = signal(false);
  const status = signal('');
  let peopleEpoch = 0;
  let pickEpoch = 0;

  const peopleView = computed(() => (people() !== undefined ? 'list' : peopleError() !== '' ? 'error' : 'loading'));
  const profileView = computed(() =>
    selected() === null ? 'none' : profileLoading() ? 'loading' : profileError() !== '' ? 'error' : 'form',
  );
  const nameMessage = computed(() => serverName() || (name().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(
    () =>
      serverEmail() ||
      (email().trim() === ''
        ? 'email is required'
        : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email())
          ? ''
          : 'email is not valid'),
  );
  const changed = computed(() => {
    const p = profile();
    return p !== undefined && (name() !== p.name || email() !== p.email);
  });
  const changes = computed(() => (changed() ? 'unsaved changes' : 'no unsaved changes'));
  const canSave = computed(() => nameMessage() === '' && emailMessage() === '' && changed() && !saving());

  const loadPeople = action(async () => {
    const epoch = ++peopleEpoch;
    refreshError('');
    if (people() === undefined) peopleError('');
    try {
      const list = await fetchPeople();
      if (epoch !== peopleEpoch) return;
      people(list);
      peopleError('');
    } catch (error) {
      if (epoch !== peopleEpoch) return;
      if (people() === undefined) peopleError(message(error));
      else refreshError(message(error));
    }
  });

  const loadProfile = action(async (id: number) => {
    const epoch = ++pickEpoch;
    selected(id);
    profile(undefined);
    profileError('');
    profileLoading(true);
    saving(false);
    status('');
    serverName('');
    serverEmail('');
    try {
      const person = await fetchPerson(id);
      if (epoch !== pickEpoch) return;
      profile(person);
      name(person.name);
      email(person.email);
      profileLoading(false);
    } catch (error) {
      if (epoch !== pickEpoch) return;
      profileError(message(error));
      profileLoading(false);
    }
  });

  const retryProfile = () => {
    const id = selected();
    if (id !== null) loadProfile(id);
  };

  const save = action(async () => {
    const current = profile();
    if (current === undefined || !canSave()) return;
    const epoch = pickEpoch;
    saving(true);
    status('saving');
    try {
      const result = await savePerson(current.id, name(), email());
      if (result.ok) loadPeople();
      if (epoch !== pickEpoch) return;
      saving(false);
      if (result.ok) {
        profile(result.person);
        name(result.person.name);
        email(result.person.email);
        serverName('');
        serverEmail('');
        status('saved');
      } else {
        serverName(result.errors.name ?? '');
        serverEmail(result.errors.email ?? '');
        status('please fix the marked fields');
      }
    } catch (error) {
      if (epoch !== pickEpoch) return;
      saving(false);
      status(`could not save: ${message(error)}`);
    }
  });

  const reset = () => {
    const p = profile();
    if (p === undefined) return;
    name(p.name);
    email(p.email);
    serverName('');
    serverEmail('');
    status('');
  };
  const nameEdited = () => {
    serverName('');
    status('');
  };
  const emailEdited = () => {
    serverEmail('');
    status('');
  };

  return {
    template: html`
      <section data-testid="people">
        ${when(peopleView() === 'loading', html`<p>loading people</p>`)}
        ${when(
          peopleView() === 'error',
          html`<p>people error: ${peopleError()}</p>
            <button data-testid="retry-people" @click=${loadPeople()}>retry</button>`,
        )}
        <button data-testid="refresh" @click=${loadPeople()}>refresh</button>
        ${when(refreshError() !== '', html`<p>could not refresh: ${refreshError()}</p>`)}
        <ul>
          ${repeat(
            people() ?? [],
            (person) => html`
              <li
                data-testid="person"
                aria-current=${selected() === person.id ? 'true' : null}
                @click=${loadProfile(person.id)}
              >
                ${person.name}
              </li>
            `,
            { key: 'id' },
          )}
        </ul>
      </section>
      <section data-testid="profile">
        ${when(profileView() === 'none', html`<p>pick a person</p>`)}
        ${when(profileView() === 'loading', html`<p>loading profile</p>`)}
        ${when(
          profileView() === 'error',
          html`<p>profile error: ${profileError()}</p>
            <button data-testid="retry-profile" @click=${retryProfile}>retry</button>`,
        )}
        ${when(
          profileView() === 'form',
          html`
            <div>
              <input data-testid="name" bind:value=${name} disabled=${saving()} @input=${nameEdited} />
              <span data-testid="name-message">${nameMessage()}</span>
            </div>
            <div>
              <input data-testid="email" bind:value=${email} disabled=${saving()} @input=${emailEdited} />
              <span data-testid="email-message">${emailMessage()}</span>
            </div>
            <p data-testid="changes">${changes()}</p>
            <button data-testid="save" disabled=${!canSave()} @click=${save()}>save</button>
            <button data-testid="reset" disabled=${saving()} @click=${reset}>reset</button>
            <p data-testid="status">${status()}</p>
          `,
        )}
      </section>
    `,
    onMount: () => {
      loadPeople();
    },
  };
});
