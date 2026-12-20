import { action, computed, defineComponent, html, linked, repeat, signal, when } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

export const App = defineComponent(() => {
  const people = computed(async () => fetchPeople());
  const selected = signal<number | undefined>(undefined);
  const profile = computed(async () => {
    const id = selected();
    if (id === undefined) return undefined;
    return fetchPerson(id);
  });

  const saved = linked(() => profile());
  const name = linked(() => saved()?.name ?? '');
  const email = linked(() => saved()?.email ?? '');
  const nameServer = signal('');
  const emailServer = signal('');
  const status = signal('');
  const inflight = signal(false);
  const epoch = { n: 0 };

  const nameCheck = computed(() => (name().trim() === '' ? 'name is required' : ''));
  const emailCheck = computed(() => {
    const value = email();
    if (value.trim() === '') return 'email is required';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : 'email is not valid';
  });
  const nameMessage = computed(() => nameServer() || nameCheck());
  const emailMessage = computed(() => emailServer() || emailCheck());
  const changed = computed(() => {
    const base = saved();
    return base !== undefined && (name() !== base.name || email() !== base.email);
  });
  const canSave = computed(() => !nameMessage() && !emailMessage() && changed() && !inflight());
  const refreshError = computed(() => (people() && people.error() ? `could not refresh: ${people.error()?.message}` : ''));

  const pick = (id: number) => {
    if (selected() === id) return;
    epoch.n += 1;
    inflight(false);
    status('');
    nameServer('');
    emailServer('');
    selected(id);
  };
  const editName = (e: Event) => {
    name((e.target as HTMLInputElement).value);
    nameServer('');
    status('');
  };
  const editEmail = (e: Event) => {
    email((e.target as HTMLInputElement).value);
    emailServer('');
    status('');
  };
  const reset = () => {
    const base = saved();
    if (!base) return;
    name(base.name);
    email(base.email);
    nameServer('');
    emailServer('');
    status('');
  };

  const save = action(async () => {
    const id = selected();
    if (id === undefined) return;
    const mine = epoch.n;
    inflight(true);
    status('saving');
    nameServer('');
    emailServer('');
    try {
      const result = await savePerson(id, name(), email());
      if (result.ok) people.reload();
      if (epoch.n !== mine) return;
      inflight(false);
      if (result.ok) {
        saved(result.person);
        name(result.person.name);
        email(result.person.email);
        status('saved');
      } else {
        nameServer(result.errors.name ?? '');
        emailServer(result.errors.email ?? '');
        status('please fix the marked fields');
      }
    } catch (error) {
      if (epoch.n !== mine) return;
      inflight(false);
      status(`could not save: ${(error as Error).message}`);
    }
  });

  return html`
    <section data-testid="people">
      ${when(
        people,
        html`
          <ul>
            ${repeat(
              people() ?? [],
              (person) => html`
                <li
                  data-testid="person"
                  aria-current=${selected() === person.id ? 'true' : null}
                  @click=${pick(person.id)}
                >
                  ${person.name}
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading people</p>`,
          failed: html`<p>people error: ${people.error()?.message}</p>
            <button data-testid="retry-people" @click=${people.reload()}>retry</button>`,
        },
      )}
      <p>${refreshError()}</p>
      <button data-testid="refresh" @click=${people.reload()}>refresh</button>
    </section>
    <section data-testid="profile">
      ${when(
        selected() === undefined,
        html`<p>pick a person</p>`,
        when(
          profile.loading(),
          html`<p>loading profile</p>`,
          when(
            profile,
            html`
              <input data-testid="name" bind:value=${name} @input=${editName} disabled=${inflight()} />
              <span data-testid="name-message">${nameMessage()}</span>
              <input data-testid="email" bind:value=${email} @input=${editEmail} disabled=${inflight()} />
              <span data-testid="email-message">${emailMessage()}</span>
              <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
              <button data-testid="save" disabled=${!canSave()} @click=${save()}>save</button>
              <button data-testid="reset" disabled=${inflight()} @click=${reset}>reset</button>
              <p data-testid="status">${status()}</p>
            `,
            {
              failed: html`<p>profile error: ${profile.error()?.message}</p>
                <button data-testid="retry-profile" @click=${profile.reload()}>retry</button>`,
            },
          ),
        ),
      )}
    </section>
  `;
});
