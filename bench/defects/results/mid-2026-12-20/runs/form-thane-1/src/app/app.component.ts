import { batch, computed, defineComponent, html, linked, repeat, signal, when } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

type Profile = { id: number; name: string; email: string };
type Request = { id: number; name: string; email: string; base: Profile };
type Outcome =
  | { kind: 'took'; base: Profile }
  | { kind: 'refused'; base: Profile; errors: { name?: string; email?: string } }
  | { kind: 'failed'; base: Profile; message: string };

const isEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

export const App = defineComponent(() => {
  const people = computed(async () => await fetchPeople());
  const refreshError = computed(() => (people() ? people.error()?.message : undefined));

  const selected = signal(0);
  const request = signal<Request | undefined>(undefined);

  const loaded = computed(async () => {
    const id = selected();
    if (id === 0) return undefined;
    return await fetchPerson(id);
  });

  const outcome = computed(async (): Promise<Outcome | undefined> => {
    const r = request();
    if (!r) return undefined;
    try {
      const result = await savePerson(r.id, r.name, r.email);
      if (result.ok) {
        people.reload();
        return { kind: 'took', base: result.person };
      }
      return { kind: 'refused', base: r.base, errors: result.errors };
    } catch (e) {
      return { kind: 'failed', base: r.base, message: e instanceof Error ? e.message : String(e) };
    }
  });

  const base = linked(() => outcome()?.base ?? loaded());
  const name = linked(() => base()?.name ?? '');
  const email = linked(() => base()?.email ?? '');
  const serverName = linked(() => {
    const o = outcome();
    return o?.kind === 'refused' ? o.errors.name : undefined;
  });
  const serverEmail = linked(() => {
    const o = outcome();
    return o?.kind === 'refused' ? o.errors.email : undefined;
  });
  const statusText = linked(() => {
    const o = outcome();
    if (!o) return '';
    if (o.kind === 'took') return 'saved';
    if (o.kind === 'refused') return 'please fix the marked fields';
    return `could not save: ${o.message}`;
  });

  const nameMessage = computed(() => serverName() ?? (name().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(
    () => serverEmail() ?? (email().trim() === '' ? 'email is required' : isEmail(email()) ? '' : 'email is not valid'),
  );
  const changed = computed(() => name() !== (base()?.name ?? '') || email() !== (base()?.email ?? ''));
  const canSave = computed(() => !nameMessage() && !emailMessage() && changed() && !outcome.loading());
  const status = computed(() => (outcome.loading() ? 'saving' : (outcome.error()?.message ?? statusText())));
  const profileLoading = computed(
    () => loaded.loading() || (loaded.error() === undefined && loaded()?.id !== selected()),
  );

  const pick = (id: number) => {
    batch(() => {
      selected(id);
      request(undefined);
    });
  };
  const onName = (e: Event) => {
    batch(() => {
      name((e.currentTarget as HTMLInputElement).value);
      serverName(undefined);
      statusText('');
    });
  };
  const onEmail = (e: Event) => {
    batch(() => {
      email((e.currentTarget as HTMLInputElement).value);
      serverEmail(undefined);
      statusText('');
    });
  };
  const save = () => {
    const current = base();
    if (!current || !canSave()) return;
    request({ id: selected(), name: name(), email: email(), base: current });
  };
  const reset = () => {
    batch(() => {
      name(base()?.name ?? '');
      email(base()?.email ?? '');
      serverName(undefined);
      serverEmail(undefined);
      statusText('');
    });
  };


  return html`
    <section data-testid="people">
      <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
      ${when(refreshError(), (message) => html`<p>could not refresh: ${message}</p>`)}
      ${when(
        people,
        html`
          <ul>
            ${repeat(
              people() ?? [],
              (person) => html`
                <li data-testid="person" aria-current=${selected() === person.id ? 'true' : null} @click=${pick(person.id)}>
                  ${person.name}
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading people</p>`,
          failed: html`
            <p>people error: ${people.error()?.message}</p>
            <button data-testid="retry-people" @click=${people.reload()}>Retry</button>
          `,
        },
      )}
    </section>
    <section data-testid="profile">
      ${when(
        selected() === 0,
        html`<p>pick a person</p>`,
        when(
          profileLoading(),
          html`<p>loading profile</p>`,
          when(
            loaded.error(),
            (error) => html`
              <p>profile error: ${error.message}</p>
              <button data-testid="retry-profile" @click=${loaded.reload()}>Retry</button>
            `,
            html`
            <label>Name <input data-testid="name" bind:value=${name} @input=${onName} disabled=${outcome.loading()} /></label>
            <span data-testid="name-message">${nameMessage()}</span>
            <label>Email <input data-testid="email" bind:value=${email} @input=${onEmail} disabled=${outcome.loading()} /></label>
            <span data-testid="email-message">${emailMessage()}</span>
            <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
            <button data-testid="save" disabled=${!canSave()} @click=${save}>Save</button>
            <button data-testid="reset" disabled=${outcome.loading()} @click=${reset}>Reset</button>
            <p data-testid="status">${status()}</p>
            `,
          ),
        ),
      )}
    </section>
  `;
});
