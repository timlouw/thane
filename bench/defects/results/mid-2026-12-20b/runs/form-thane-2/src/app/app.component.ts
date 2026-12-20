import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

type Person = { id: number; name: string };
type Profile = { id: number; name: string; email: string };

const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export const App = defineComponent(() => {
  // people
  const people = signal<Person[] | undefined>(undefined);
  const peopleLoading = signal(true);
  const peopleError = signal('');
  const refreshError = signal('');
  let peopleToken = 0;

  const loadPeople = action(async () => {
    const mine = ++peopleToken;
    refreshError('');
    if (people() === undefined) {
      peopleError('');
      peopleLoading(true);
    }
    try {
      const list = await fetchPeople();
      if (mine !== peopleToken) return;
      people(list);
      peopleLoading(false);
      peopleError('');
      refreshError('');
    } catch (e) {
      if (mine !== peopleToken) return;
      const message = e instanceof Error ? e.message : String(e);
      if (people() === undefined) {
        peopleLoading(false);
        peopleError(message);
      } else refreshError(message);
    }
  });

  // profile
  const picked = signal<number | undefined>(undefined);
  const profile = signal<Profile | undefined>(undefined);
  const profileLoading = signal(false);
  const profileError = signal('');
  let generation = 0;

  const nameVal = signal('');
  const emailVal = signal('');
  const nameServer = signal('');
  const emailServer = signal('');
  const saving = signal(false);
  const status = signal('');

  const load = action(async (id: number) => {
    const mine = ++generation;
    picked(id);
    profile(undefined);
    profileError('');
    profileLoading(true);
    saving(false);
    status('');
    nameServer('');
    emailServer('');
    try {
      const p = await fetchPerson(id);
      if (mine !== generation) return;
      profile(p);
      nameVal(p.name);
      emailVal(p.email);
      profileLoading(false);
    } catch (e) {
      if (mine !== generation) return;
      profileLoading(false);
      profileError(e instanceof Error ? e.message : String(e));
    }
  });

  const nameMessage = computed(() => nameServer() || (nameVal().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(
    () => emailServer() || (emailVal().trim() === '' ? 'email is required' : emailOk(emailVal()) ? '' : 'email is not valid'),
  );
  const dirty = computed(() => {
    const p = profile();
    return p !== undefined && (nameVal() !== p.name || emailVal() !== p.email);
  });
  const canSave = computed(() => nameMessage() === '' && emailMessage() === '' && dirty() && !saving());

  const editName = (e: Event) => {
    nameVal((e.target as HTMLInputElement).value);
    nameServer('');
    status('');
  };
  const editEmail = (e: Event) => {
    emailVal((e.target as HTMLInputElement).value);
    emailServer('');
    status('');
  };
  const reset = () => {
    const p = profile();
    if (!p) return;
    nameVal(p.name);
    emailVal(p.email);
    nameServer('');
    emailServer('');
    status('');
  };

  const save = action(async () => {
    const p = profile();
    if (!p || !canSave()) return;
    const mine = generation;
    saving(true);
    status('saving');
    let result;
    try {
      result = await savePerson(p.id, nameVal(), emailVal());
    } catch (e) {
      if (mine !== generation) return;
      saving(false);
      status(`could not save: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    if (result.ok) loadPeople();
    if (mine !== generation) return;
    saving(false);
    if (result.ok) {
      profile(result.person);
      nameVal(result.person.name);
      emailVal(result.person.email);
      nameServer('');
      emailServer('');
      status('saved');
    } else {
      nameServer(result.errors.name ?? '');
      emailServer(result.errors.email ?? '');
      status('please fix the marked fields');
    }
  });


  const form = html`
    <div>
      <input
        data-testid="name"
        value=${nameVal()}
        disabled=${saving()}
        @input=${editName}
      />
      <span data-testid="name-message">${nameMessage()}</span>
    </div>
    <div>
      <input
        data-testid="email"
        value=${emailVal()}
        disabled=${saving()}
        @input=${editEmail}
      />
      <span data-testid="email-message">${emailMessage()}</span>
    </div>
    <p data-testid="changes">${dirty() ? 'unsaved changes' : 'no unsaved changes'}</p>
    <button data-testid="save" disabled=${!canSave()} @click=${save}>Save</button>
    <button data-testid="reset" disabled=${saving()} @click=${reset}>Reset</button>
    <p data-testid="status">${status()}</p>
  `;

  const profileBody = html`
    ${when(
      profileLoading(),
      html`<p>loading profile</p>`,
      when(
        profileError() !== '',
        html`<p>profile error: ${profileError()}</p>
          <button data-testid="retry-profile" @click=${load(picked() ?? 0)}>Retry</button>`,
        when(profile() !== undefined, form),
      ),
    )}
  `;

  const peopleBody = html`
    ${when(
      peopleLoading(),
      html`<p>loading people</p>`,
      when(
        peopleError() !== '',
        html`<p>people error: ${peopleError()}</p>
          <button data-testid="retry-people" @click=${loadPeople()}>Retry</button>`,
        html`<ul>
          ${repeat(
            people() ?? [],
            (person) => html`<li
              data-testid="person"
              aria-current=${picked() === person.id ? 'true' : null}
              @click=${load(person.id)}
            >
              ${person.name}
            </li>`,
            { key: 'id' },
          )}
        </ul>`,
      ),
    )}
  `;

  return {
    onMount: () => {
      loadPeople();
    },
    template: html`
    <section data-testid="people">
      ${peopleBody}
      <button data-testid="refresh" @click=${loadPeople()}>Refresh</button>
      ${when(refreshError() !== '', html`<p>could not refresh: ${refreshError()}</p>`)}
    </section>
    <section data-testid="profile">
      ${when(picked() === undefined, html`<p>pick a person</p>`, profileBody)}
    </section>
  `,
  };
});
