import { action, computed, defineComponent, html, linked, repeat, signal, when } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

type Profile = { id: number; name: string; email: string };

export const App = defineComponent(() => {
  const selected = signal<number | undefined>(undefined);

  const people = computed(async () => await fetchPeople());
  const profile = computed(async () => {
    const id = selected();
    if (id === undefined) return undefined;
    return await fetchPerson(id);
  });

  const saved = linked<Profile | undefined>(() => profile());
  const name = linked(() => saved()?.name ?? '');
  const email = linked(() => saved()?.email ?? '');
  const nameErr = linked(() => (profile() ? '' : ''));
  const emailErr = linked(() => (profile() ? '' : ''));
  const status = linked(() => (profile() ? '' : ''));
  const inAir = signal<Profile[]>([]);

  const nameMsg = computed(() => nameErr() || (name().trim() === '' ? 'name is required' : ''));
  const emailMsg = computed(() => {
    if (emailErr()) return emailErr();
    const value = email();
    if (value.trim() === '') return 'email is required';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : 'email is not valid';
  });
  const dirty = computed(() => name() !== saved()?.name || email() !== saved()?.email);
  const busy = computed(() => inAir().includes(profile() as Profile));
  const canSave = computed(() => !nameMsg() && !emailMsg() && dirty() && !busy());
  const statusText = computed(() => (busy() ? 'saving' : status()));

  const save = action(async () => {
    const current = profile();
    if (!current) return;
    const sentName = name();
    const sentEmail = email();
    status('');
    inAir([...inAir(), current]);
    try {
      const result = await savePerson(current.id, sentName, sentEmail);
      inAir(inAir().filter((p) => p !== current));
      if (result.ok) people.reload();
      if (profile() !== current) return;
      if (result.ok) {
        saved(result.person);
        name(result.person.name);
        email(result.person.email);
        nameErr('');
        emailErr('');
        status('saved');
      } else {
        nameErr(result.errors.name ?? '');
        emailErr(result.errors.email ?? '');
        status('please fix the marked fields');
      }
    } catch (error) {
      inAir(inAir().filter((p) => p !== current));
      if (profile() !== current) return;
      status(`could not save: ${(error as Error).message}`);
    }
  });

  const reset = () => {
    name(saved()?.name ?? '');
    email(saved()?.email ?? '');
    nameErr('');
    emailErr('');
    status('');
  };
  const editName = (e: Event) => {
    name((e.currentTarget as HTMLInputElement).value);
    nameErr('');
    status('');
  };
  const editEmail = (e: Event) => {
    email((e.currentTarget as HTMLInputElement).value);
    emailErr('');
    status('');
  };

  return html`
    <section data-testid="people">
      <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
      ${when(
        people(),
        (list) => html`
          ${when(people.error(), (e) => html`<p>could not refresh: ${e.message}</p>`)}
          <ul>
            ${repeat(
              list,
              (person) => html`<li
                data-testid="person"
                aria-current=${selected() === person.id ? 'true' : null}
                @click=${selected(person.id)}
              >
                ${person.name}
              </li>`,
              { key: 'id' },
            )}
          </ul>
        `,
        when(
          people.loading(),
          html`<p>loading people</p>`,
          when(
            people.error(),
            (e) => html`<p>people error: ${e.message}</p><button data-testid="retry-people" @click=${people.reload()}>Retry</button>`,
            html`<p>loading people</p>`,
          ),
        ),
      )}
    </section>
    <section data-testid="profile">
      ${when(
        selected() === undefined,
        html`<p>pick a person</p>`,
        when(
          profile.loading(),
          html`<p>loading profile</p>`,
          when(
            profile.error(),
            (e) => html`<p>profile error: ${e.message}</p><button data-testid="retry-profile" @click=${profile.reload()}>Retry</button>`,
            when(
              profile(),
              html`
                <input data-testid="name" value=${name()} disabled=${busy()} @input=${editName} />
                <span data-testid="name-message">${nameMsg()}</span>
                <input data-testid="email" value=${email()} disabled=${busy()} @input=${editEmail} />
                <span data-testid="email-message">${emailMsg()}</span>
                <p data-testid="changes">${dirty() ? 'unsaved changes' : 'no unsaved changes'}</p>
                <button data-testid="save" disabled=${!canSave()} @click=${save()}>Save</button>
                <button data-testid="reset" disabled=${busy()} @click=${reset}>Reset</button>
                <p data-testid="status">${statusText()}</p>
              `,
            ),
          ),
        ),
      )}
    </section>
  `;
});
