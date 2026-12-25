import { action, computed, defineComponent, html, linked, signal, when } from 'thane';
import { fetchPerson, savePerson, type Profile } from '../api.js';
import { people } from './people.store.js';

const checkName = (name: string) => (name.trim() === '' ? 'name is required' : '');
const checkEmail = (email: string) =>
  email.trim() === '' ? 'email is required' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'email is not valid';

// One picked person's form. It is mounted again for each pick, so nothing of an earlier pick, nor its
// save, can show in it.
export const ProfileEditor = defineComponent<{ id: number }>(({ props }) => {
  const loaded = computed(async () => fetchPerson(props.id));
  const saved = signal<Profile | undefined>(undefined);
  const current = computed(() => saved() ?? loaded());
  const name = linked(() => current()?.name ?? '');
  const email = linked(() => current()?.email ?? '');
  const serverName = signal<string | undefined>(undefined);
  const serverEmail = signal<string | undefined>(undefined);
  const status = signal('');

  const nameMessage = computed(() => serverName() ?? checkName(name()));
  const emailMessage = computed(() => serverEmail() ?? checkEmail(email()));
  const dirty = computed(() => {
    const now = current();
    return now !== undefined && (name() !== now.name || email() !== now.email);
  });

  const save = action(async () => {
    status('saving');
    let result;
    try {
      result = await savePerson(props.id, name(), email());
    } catch (error) {
      status(`could not save: ${(error as Error).message}`);
      return;
    }
    if (result.ok) {
      saved(result.person);
      status('saved');
      people.reload();
    } else {
      serverName(result.errors.name);
      serverEmail(result.errors.email);
      status('please fix the marked fields');
    }
  });

  const canSave = computed(() => !nameMessage() && !emailMessage() && dirty() && !save.pending());
  const shownStatus = computed(() => (save.pending() ? 'saving' : status()));

  const editName = () => {
    serverName(undefined);
    status('');
  };
  const editEmail = () => {
    serverEmail(undefined);
    status('');
  };
  const reset = () => {
    const now = current();
    name(now?.name ?? '');
    email(now?.email ?? '');
    serverName(undefined);
    serverEmail(undefined);
    status('');
  };

  return {
    template: html`
      ${when(
        loaded,
        html`
          <form>
            <label>Name <input data-testid="name" bind:value=${name} disabled=${save.pending()} @input=${editName} /></label>
            <small data-testid="name-message">${nameMessage()}</small>
            <label>Email <input data-testid="email" bind:value=${email} disabled=${save.pending()} @input=${editEmail} /></label>
            <small data-testid="email-message">${emailMessage()}</small>
            <p data-testid="changes">${dirty() ? 'unsaved changes' : 'no unsaved changes'}</p>
            <button type="button" data-testid="save" disabled=${!canSave()} @click=${() => save()}>Save</button>
            <button type="button" data-testid="reset" disabled=${save.pending()} @click=${reset}>Reset</button>
            <p data-testid="status">${shownStatus()}</p>
          </form>
        `,
        {
          loading: html`<p>loading profile</p>`,
          failed: html`<p>profile error: ${loaded.error()?.message}</p><button type="button" data-testid="retry-profile" @click=${loaded.reload()}>Retry</button>`,
        },
      )}
    `,
  };
});
