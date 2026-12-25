import { action, computed, defineComponent, html, linked, signal, when } from 'thane';
import { fetchPerson, savePerson } from '../api.js';
import type { FieldErrors } from '../api.js';
import { people, savesInAir } from './people.store.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// One for each pick: picking another person destroys it, with all that was typed and all that is in the air
export const ProfileForm = defineComponent<{ id: number }>(({ props }) => {
  const profile = computed(async () => fetchPerson(props.id));
  // The profile as last loaded or saved
  const baseline = linked(() => profile());
  const name = linked(() => baseline()?.name ?? '');
  const email = linked(() => baseline()?.email ?? '');
  const refused = signal<FieldErrors>({});
  const outcome = signal<'' | 'sent' | 'saved' | 'refused'>('');

  const nameMessage = computed(() => refused().name ?? (name().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(
    () =>
      refused().email ??
      (email().trim() === '' ? 'email is required' : EMAIL.test(email()) ? '' : 'email is not valid'),
  );
  const changed = computed(() => name() !== baseline()?.name || email() !== baseline()?.email);

  const save = action(async () => {
    const id = props.id;
    outcome('sent');
    savesInAir([...savesInAir(), id]);
    try {
      const result = await savePerson(id, name(), email());
      if (result.ok) {
        baseline(result.person);
        name(result.person.name);
        email(result.person.email);
        refused({});
        outcome('saved');
        people.reload();
      } else {
        refused(result.errors);
        outcome('refused');
      }
    } finally {
      const left = [...savesInAir()];
      left.splice(left.indexOf(id), 1);
      savesInAir(left);
    }
  });

  const canSave = computed(
    () => !nameMessage() && !emailMessage() && changed() && !savesInAir().includes(props.id),
  );
  const status = computed(() => {
    if (save.pending()) return 'saving';
    if (outcome() === 'saved') return 'saved';
    if (outcome() === 'refused') return 'please fix the marked fields';
    const error = save.error();
    return outcome() === 'sent' && error ? `could not save: ${error.message}` : '';
  });

  const submit = () => {
    if (canSave()) save();
  };
  const editName = () => {
    refused({ ...refused(), name: undefined });
    outcome('');
  };
  const editEmail = () => {
    refused({ ...refused(), email: undefined });
    outcome('');
  };
  const reset = () => {
    name(baseline()?.name ?? '');
    email(baseline()?.email ?? '');
    refused({});
    outcome('');
  };

  return html`
    <div>
      ${when(
        profile,
        html`
          <form @submit.prevent=${submit}>
            <label>Name <input data-testid="name" bind:value=${name} @input=${editName} disabled=${save.pending()} /></label>
            <p data-testid="name-message">${nameMessage()}</p>
            <label>Email <input data-testid="email" bind:value=${email} @input=${editEmail} disabled=${save.pending()} /></label>
            <p data-testid="email-message">${emailMessage()}</p>
            <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
            <button data-testid="save" disabled=${!canSave()}>Save</button>
            <button type="button" data-testid="reset" @click=${reset} disabled=${save.pending()}>Reset</button>
          </form>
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
      <p data-testid="status">${status()}</p>
    </div>
  `;
});
