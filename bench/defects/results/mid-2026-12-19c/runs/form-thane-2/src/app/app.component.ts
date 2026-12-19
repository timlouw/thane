import { defineComponent, html, repeat, when } from 'thane';
import {
  canSave, dirty, editEmail, editName, email, emailMessage, loadPeople, name, nameMessage, people, peopleError,
  pick, picked, profileError, refreshError, reset, retryProfile, save, saving, status, view,
} from './profile.store.js';

export const App = defineComponent(() => ({
  template: html`
    <section data-testid="people">
      <button data-testid="refresh" @click=${loadPeople()}>refresh</button>
      ${when(refreshError() !== '', html`<p>could not refresh: ${refreshError()}</p>`)}
      ${when(
        people() === null,
        when(
          peopleError() !== '',
          html`<p>people error: ${peopleError()}</p><button data-testid="retry-people" @click=${loadPeople()}>retry</button>`,
          html`<p>loading people</p>`,
        ),
        html`<ul>
          ${repeat(
            people() ?? [],
            (p) => html`<li data-testid="person" aria-current=${picked() === p.id ? 'true' : null} @click=${pick(p.id)}>${p.name}</li>`,
            { key: 'id' },
          )}
        </ul>`,
      )}
    </section>
    <section data-testid="profile">
      ${when(
        view() === 'none',
        html`<p>pick a person</p>`,
        when(
          view() === 'loading',
          html`<p>loading profile</p>`,
          when(
            view() === 'error',
            html`<p>profile error: ${profileError()}</p><button data-testid="retry-profile" @click=${retryProfile()}>retry</button>`,
            html`<form @submit.prevent=${save()}>
              <input data-testid="name" value=${name()} disabled=${saving()} @input=${(e: Event) => editName((e.target as HTMLInputElement).value)} />
              <span data-testid="name-message">${nameMessage()}</span>
              <input data-testid="email" value=${email()} disabled=${saving()} @input=${(e: Event) => editEmail((e.target as HTMLInputElement).value)} />
              <span data-testid="email-message">${emailMessage()}</span>
              <p data-testid="changes">${dirty() ? 'unsaved changes' : 'no unsaved changes'}</p>
              <button type="button" data-testid="save" disabled=${!canSave()} @click=${save()}>save</button>
              <button type="button" data-testid="reset" disabled=${saving()} @click=${reset()}>reset</button>
              <p data-testid="status">${status()}</p>
            </form>`,
          ),
        ),
      )}
    </section>
  `,
  onMount: () => {
    void loadPeople();
  },
}));
