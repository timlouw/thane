import { action, batch, computed, defineComponent, html, linked, signal, when } from 'thane';
import { fetchPerson, savePerson } from '../api.js';
import { people, savingIds } from './people.store.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ProfileForm = defineComponent<{ id: number }>(({ props }) => {
  const loaded = computed(async () => await fetchPerson(props.id));
  // The profile as last loaded or saved
  const saved = linked(() => loaded());
  const name = linked(() => loaded()?.name ?? '');
  const email = linked(() => loaded()?.email ?? '');
  const serverName = signal<string | undefined>(undefined);
  const serverEmail = signal<string | undefined>(undefined);
  const outcome = signal('');

  const nameMessage = computed(() => serverName() ?? (name().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(() => {
    const refused = serverEmail();
    if (refused !== undefined) return refused;
    if (email().trim() === '') return 'email is required';
    return EMAIL.test(email()) ? '' : 'email is not valid';
  });
  const changed = computed(() => name() !== saved()?.name || email() !== saved()?.email);

  const save = action(async () => {
    const id = props.id;
    outcome('');
    savingIds([...savingIds(), id]);
    try {
      const result = await savePerson(id, name(), email());
      if (result.ok) {
        batch(() => {
          saved(result.person);
          name(result.person.name);
          email(result.person.email);
          outcome('saved');
        });
        people.reload();
      } else {
        batch(() => {
          serverName(result.errors.name);
          serverEmail(result.errors.email);
          outcome('please fix the marked fields');
        });
      }
    } catch (error) {
      outcome(`could not save: ${error instanceof Error ? error.message : String(error)}`);
    }
    savingIds(savingIds().filter((other) => other !== id));
  });

  const cannotSave = computed(
    () => nameMessage() !== '' || emailMessage() !== '' || !changed() || savingIds().includes(props.id),
  );

  const reset = () => {
    batch(() => {
      name(saved()?.name ?? '');
      email(saved()?.email ?? '');
      serverName(undefined);
      serverEmail(undefined);
      outcome('');
    });
  };
  const editedName = () => {
    batch(() => {
      serverName(undefined);
      outcome('');
    });
  };
  const editedEmail = () => {
    batch(() => {
      serverEmail(undefined);
      outcome('');
    });
  };

  return html`
    <div>
      ${when(
        loaded,
        html`
          <form @submit.prevent=${save()}>
            <label>
              Name
              <input type="text" data-testid="name" bind:value=${name} @input=${editedName} disabled=${save.pending()} />
            </label>
            <p data-testid="name-message">${nameMessage()}</p>
            <label>
              Email
              <input type="text" data-testid="email" bind:value=${email} @input=${editedEmail} disabled=${save.pending()} />
            </label>
            <p data-testid="email-message">${emailMessage()}</p>
            <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
            <button data-testid="save" disabled=${cannotSave()}>Save</button>
            <button type="button" data-testid="reset" @click=${reset} disabled=${save.pending()}>Reset</button>
            <p data-testid="status">${save.pending() ? 'saving' : outcome()}</p>
          </form>
        `,
        {
          loading: html`<p>loading profile</p>`,
          failed: html`
            <p>profile error: ${loaded.error()?.message}</p>
            <button type="button" data-testid="retry-profile" @click=${loaded.reload()}>Retry</button>
          `,
        },
      )}
    </div>
  `;
});
