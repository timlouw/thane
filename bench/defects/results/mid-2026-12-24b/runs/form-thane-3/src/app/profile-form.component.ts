import { action, batch, computed, defineComponent, html, linked, signal, when } from 'thane';
import { fetchPerson, savePerson } from '../api.js';
import { inAir, people } from './people.store.js';

const checkName = (name: string) => (name.trim() ? '' : 'name is required');
const checkEmail = (email: string) => {
  if (!email.trim()) return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'email is not valid';
};

// Mounted anew for each pick: nothing typed, loading or saving here reaches the form of another pick
export const ProfileForm = defineComponent<{ id: number }>(({ props }) => {
  const profile = computed(async () => await fetchPerson(props.id));
  const saved = linked(() => profile());
  const name = linked(() => profile()?.name ?? '');
  const email = linked(() => profile()?.email ?? '');
  const serverName = signal('');
  const serverEmail = signal('');
  const status = signal('');

  const nameMessage = computed(() => serverName() || checkName(name()));
  const emailMessage = computed(() => serverEmail() || checkEmail(email()));
  const changed = computed(() => name() !== saved()?.name || email() !== saved()?.email);
  const busy = computed(() => status() === 'saving');
  const canSave = computed(
    () => !nameMessage() && !emailMessage() && changed() && !inAir().includes(props.id),
  );

  const clearServer = () => {
    serverName('');
    serverEmail('');
  };
  const reset = () => {
    batch(() => {
      name(saved()?.name ?? '');
      email(saved()?.email ?? '');
      clearServer();
      status('');
    });
  };
  const save = action(async () => {
    if (!canSave()) return;
    const id = props.id;
    inAir([...inAir(), id]);
    status('saving');
    try {
      const result = await savePerson(id, name(), email());
      if (result.ok) {
        saved(result.person);
        name(result.person.name);
        email(result.person.email);
        clearServer();
        status('saved');
        people.reload();
      } else {
        serverName(result.errors.name ?? '');
        serverEmail(result.errors.email ?? '');
        status('please fix the marked fields');
      }
    } catch (error) {
      status(`could not save: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      inAir(inAir().filter((other) => other !== id));
    }
  });

  const editName = () => {
    batch(() => {
      serverName('');
      status('');
    });
  };
  const editEmail = () => {
    batch(() => {
      serverEmail('');
      status('');
    });
  };

  return html`
    <div>
      ${when(
        profile,
        html`
          <div>
            <label>Name <input data-testid="name" bind:value=${name} disabled=${busy()} @input=${editName} /></label>
            <p data-testid="name-message">${nameMessage()}</p>
            <label>Email <input data-testid="email" bind:value=${email} disabled=${busy()} @input=${editEmail} /></label>
            <p data-testid="email-message">${emailMessage()}</p>
            <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
            <button data-testid="save" disabled=${!canSave()} @click=${save}>Save</button>
            <button data-testid="reset" disabled=${busy()} @click=${reset}>Reset</button>
            <p data-testid="status">${status()}</p>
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
