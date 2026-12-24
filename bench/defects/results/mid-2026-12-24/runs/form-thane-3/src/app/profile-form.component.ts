import { action, computed, defineComponent, html, linked, signal, when } from 'thane';
import { fetchPerson, savePerson } from '../api.js';
import { people, savingIds } from './people.store.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NO_ERRORS = { name: '', email: '' };

// Mounted afresh for each person picked: what was typed, and what a save answers, goes with it
export const ProfileForm = defineComponent<{ id: number }>(({ props }) => {
  const profile = computed(async () => await fetchPerson(props.id));
  // The profile as last loaded or saved
  const base = linked(() => profile());
  const name = linked(() => base()?.name ?? '');
  const email = linked(() => base()?.email ?? '');
  const refused = signal(NO_ERRORS);
  const outcome = signal('');

  const nameMessage = computed(() => refused().name || (name().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(() => {
    if (refused().email) return refused().email;
    if (email().trim() === '') return 'email is required';
    return EMAIL.test(email()) ? '' : 'email is not valid';
  });
  const changed = computed(() => name() !== (base()?.name ?? '') || email() !== (base()?.email ?? ''));

  const save = action(async () => {
    const id = props.id;
    outcome('');
    savingIds([...savingIds(), id]);
    try {
      const result = await savePerson(id, name(), email());
      if (result.ok) {
        base(result.person);
        name(result.person.name);
        email(result.person.email);
        outcome('saved');
        people.reload();
      } else {
        refused({ name: result.errors.name ?? '', email: result.errors.email ?? '' });
        outcome('please fix the marked fields');
      }
    } catch (error) {
      outcome(`could not save: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      savingIds(savingIds().filter((other) => other !== id));
    }
  });
  const canSave = computed(
    () => !nameMessage() && !emailMessage() && changed() && !save.pending() && !savingIds().includes(props.id),
  );
  const submit = () => {
    if (canSave()) save();
  };
  const editName = () => {
    refused({ ...refused(), name: '' });
    outcome('');
  };
  const editEmail = () => {
    refused({ ...refused(), email: '' });
    outcome('');
  };
  const reset = () => {
    name(base()?.name ?? '');
    email(base()?.email ?? '');
    refused(NO_ERRORS);
    outcome('');
  };

  const form = html`
    <form @submit.prevent=${submit}>
      <label>Name <input data-testid="name" bind:value=${name} @input=${editName} disabled=${save.pending()} /></label>
      <p data-testid="name-message">${nameMessage()}</p>
      <label>Email <input data-testid="email" bind:value=${email} @input=${editEmail} disabled=${save.pending()} /></label>
      <p data-testid="email-message">${emailMessage()}</p>
      <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
      <button data-testid="save" disabled=${!canSave()}>Save</button>
      <button type="button" data-testid="reset" disabled=${save.pending()} @click=${reset}>Reset</button>
      <p data-testid="status">${save.pending() ? 'saving' : outcome()}</p>
    </form>
  `;

  return html`
    <div>
      ${when(
        profile.loading(),
        html`<p>loading profile</p>`,
        when(profile, form, {
          failed: html`
            <div>
              <p>profile error: ${profile.error()?.message}</p>
              <button data-testid="retry-profile" @click=${profile.reload()}>Retry</button>
            </div>
          `,
        }),
      )}
    </div>
  `;
});
