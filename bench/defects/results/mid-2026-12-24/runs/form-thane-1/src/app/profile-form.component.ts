import { action, computed, defineComponent, html, linked, signal, when } from 'thane';
import { fetchPerson, savePerson } from '../api.js';
import { inFlight, people } from './people.store.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// One per pick: what a destroyed form's save writes is seen by nothing
export const ProfileForm = defineComponent<{ id: number }>(({ props }) => {
  const profile = computed(async () => await fetchPerson(props.id));
  // The profile as last loaded or saved, and the two fields
  const saved = linked(() => profile());
  const name = linked(() => profile()?.name ?? '');
  const email = linked(() => profile()?.email ?? '');
  const serverName = signal('');
  const serverEmail = signal('');
  const outcome = signal('');
  const saving = signal(false);

  const nameMessage = computed(() => serverName() || (name().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(() => {
    if (serverEmail()) return serverEmail();
    if (email().trim() === '') return 'email is required';
    return EMAIL.test(email()) ? '' : 'email is not valid';
  });
  const changed = computed(() => name() !== saved()?.name || email() !== saved()?.email);
  const canSave = computed(
    () => !nameMessage() && !emailMessage() && changed() && !inFlight().includes(props.id),
  );

  const save = action(async () => {
    outcome('');
    saving(true);
    inFlight([...inFlight(), props.id]);
    try {
      const result = await savePerson(props.id, name(), email());
      if (result.ok) {
        people.reload();
        saved(result.person);
        name(result.person.name);
        email(result.person.email);
        outcome('saved');
      } else {
        serverName(result.errors.name ?? '');
        serverEmail(result.errors.email ?? '');
        outcome('please fix the marked fields');
      }
    } catch (error) {
      outcome(`could not save: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      saving(false);
      inFlight(inFlight().filter((id) => id !== props.id));
    }
  });

  const reset = () => {
    name(saved()?.name ?? '');
    email(saved()?.email ?? '');
    serverName('');
    serverEmail('');
    outcome('');
  };

  return html`
    <div>
      ${when(
        profile,
        html`
          <div>
            <label>
              Name
              <input
                data-testid="name"
                bind:value=${name}
                disabled=${saving()}
                @input=${() => {
                  serverName('');
                  outcome('');
                }}
              />
            </label>
            <p data-testid="name-message">${nameMessage()}</p>
            <label>
              Email
              <input
                data-testid="email"
                bind:value=${email}
                disabled=${saving()}
                @input=${() => {
                  serverEmail('');
                  outcome('');
                }}
              />
            </label>
            <p data-testid="email-message">${emailMessage()}</p>
            <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
            <button data-testid="save" disabled=${!canSave()} @click=${save()}>Save</button>
            <button data-testid="reset" disabled=${saving()} @click=${reset}>Reset</button>
            <p data-testid="status">${saving() ? 'saving' : outcome()}</p>
          </div>
        `,
        {
          loading: html`<p>loading profile</p>`,
          failed: html`
            <div>
              <p>profile error: ${profile.error()?.message}</p>
              <button data-testid="retry-profile" @click=${profile.reload()}>Retry</button>
            </div>
          `,
        },
      )}
    </div>
  `;
});
