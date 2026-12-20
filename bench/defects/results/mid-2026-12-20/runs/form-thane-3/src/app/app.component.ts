import { batch, computed, defineComponent, effect, html, linked, repeat, signal, when } from 'thane';
import type { Profile } from '../api.js';
import { outcome, people, picked, profile, request } from './profile.store.js';

let forms = 0;

const emailProblem = (value: string): string => {
  if (value.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : 'email is not valid';
};

export const ProfileForm = defineComponent<{ profile: Profile }>(({ props }) => {
  const me = ++forms;
  const name = linked(() => props.profile.name);
  const email = linked(() => props.profile.email);
  const base = linked(() => props.profile);
  const serverName = signal<string | undefined>(undefined);
  const serverEmail = signal<string | undefined>(undefined);
  const acked = signal<unknown>(undefined);

  const mine = computed(() => request()?.form === me);
  const saving = computed(() => mine() && outcome.loading());
  const answer = computed(() => (mine() && !outcome.loading() ? (outcome.error() ?? outcome()) : undefined));
  const shown = computed(() => (answer() === acked() ? undefined : answer()));

  effect(() => {
    const a = shown();
    if (!a || a instanceof Error) return;
    const result = a.result;
    batch(() => {
      if (result.ok) {
        base(result.person);
        name(result.person.name);
        email(result.person.email);
        serverName(undefined);
        serverEmail(undefined);
      } else {
        serverName(result.errors.name);
        serverEmail(result.errors.email);
      }
    });
  });

  const nameMessage = computed(() => serverName() || (name().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(() => serverEmail() || emailProblem(email()));
  const changed = computed(() => name() !== base().name || email() !== base().email);
  const canSave = computed(() => nameMessage() === '' && emailMessage() === '' && changed() && !saving());
  const status = computed(() => {
    if (saving()) return 'saving';
    const a = shown();
    if (!a) return '';
    if (a instanceof Error) return `could not save: ${a.message}`;
    return a.result.ok ? 'saved' : 'please fix the marked fields';
  });

  const editName = () => {
    serverName(undefined);
    acked(answer());
  };
  const editEmail = () => {
    serverEmail(undefined);
    acked(answer());
  };
  const save = () => {
    request({ form: me, id: props.profile.id, name: name(), email: email() });
  };
  const reset = () => {
    batch(() => {
      name(base().name);
      email(base().email);
      serverName(undefined);
      serverEmail(undefined);
      acked(answer());
    });
  };

  return html`
    <div>
      <input data-testid="name" bind:value=${name} @input=${editName} disabled=${saving()} />
      <span data-testid="name-message">${nameMessage()}</span>
    </div>
    <div>
      <input data-testid="email" bind:value=${email} @input=${editEmail} disabled=${saving()} />
      <span data-testid="email-message">${emailMessage()}</span>
    </div>
    <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
    <button data-testid="save" @click=${save} disabled=${!canSave()}>Save</button>
    <button data-testid="reset" @click=${reset} disabled=${saving()}>Reset</button>
    <p data-testid="status">${status()}</p>
  `;
});

export const App = defineComponent(() => {
  const current = computed(() => {
    const p = profile();
    return !profile.loading() && !profile.error() && p && p.id === picked() ? p : undefined;
  });

  return html`
    <section data-testid="people">
      ${when(
        people() !== undefined,
        html`
          <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
          ${when(people.error(), (error) => html`<p>could not refresh: ${error.message}</p>`)}
          <ul>
            ${repeat(
              people() ?? [],
              (person) => html`
                <li
                  data-testid="person"
                  aria-current=${picked() === person.id ? 'true' : null}
                  @click=${picked(person.id)}
                >
                  ${person.name}
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
        when(
          people.error(),
          (error) => html`
            <p>people error: ${error.message}</p>
            <button data-testid="retry-people" @click=${people.reload()}>Retry</button>
          `,
          html`<p>loading people</p>`,
        ),
      )}
    </section>
    <section data-testid="profile">
      ${when(
        picked() === null,
        html`<p>pick a person</p>`,
        when(
          current(),
          (loaded) => html`${ProfileForm({ profile: loaded })}`,
          when(
            profile.error(),
            (error) => html`
              <p>profile error: ${error.message}</p>
              <button data-testid="retry-profile" @click=${profile.reload()}>Retry</button>
            `,
            html`<p>loading profile</p>`,
          ),
        ),
      )}
    </section>
  `;
});
