import { batch, computed, defineComponent, html, linked, signal } from 'thane';
import type { FieldErrors, Profile } from '../api.js';
import { inAir, save, type Form } from './people.store.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ProfileForm = defineComponent<{ profile: Profile }>(({ props }) => {
  const form: Form = {
    name: linked(() => props.profile.name),
    email: linked(() => props.profile.email),
    saved: linked(() => props.profile),
    refused: signal<FieldErrors>({}),
    status: signal(''),
  };
  const { name, email, saved, refused, status } = form;

  const nameMessage = computed(() => refused().name ?? (name().trim() === '' ? 'name is required' : ''));
  const emailMessage = computed(() => {
    if (refused().email !== undefined) return refused().email;
    if (email().trim() === '') return 'email is required';
    return EMAIL.test(email()) ? '' : 'email is not valid';
  });
  const changed = computed(() => name() !== saved().name || email() !== saved().email);
  const saving = computed(() => status() === 'saving');
  const blocked = computed(
    () => !!nameMessage() || !!emailMessage() || !changed() || inAir().includes(saved().id),
  );

  const edited = (field: keyof FieldErrors) => {
    batch(() => {
      refused({ ...refused(), [field]: undefined });
      status('');
    });
  };
  const reset = () => {
    batch(() => {
      name(saved().name);
      email(saved().email);
      refused({});
      status('');
    });
  };

  return html`
    <form @submit.prevent=${save(form)}>
      <p>
        <label>Name <input type="text" data-testid="name" bind:value=${name} @input=${edited('name')} disabled=${saving()} /></label>
        <span data-testid="name-message">${nameMessage()}</span>
      </p>
      <p>
        <label>Email <input type="text" data-testid="email" bind:value=${email} @input=${edited('email')} disabled=${saving()} /></label>
        <span data-testid="email-message">${emailMessage()}</span>
      </p>
      <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
      <button data-testid="save" disabled=${blocked()}>Save</button>
      <button type="button" data-testid="reset" @click=${reset} disabled=${saving()}>Reset</button>
      <p data-testid="status">${status()}</p>
    </form>
  `;
});
