import { defineComponent, html, repeat, when } from 'thane';
import {
  canSave, dirty, editEmail, editName, email, emailMessage, failure, list, loadPeople, name,
  nameMessage, pending, pick, picked, profileError, reset, retryProfile, save, saving, state, status,
} from './profile.store.js';

export const App = defineComponent(() => ({
  template: html`
    <section data-testid="people">
      ${when(
        list(),
        (people) => html`
          <ul>
            ${repeat(
              people,
              (p) => html`<li data-testid="person" aria-current=${picked() === p.id ? 'true' : null} @click=${pick(p.id)}>${p.name}</li>`,
              { key: 'id' },
            )}
          </ul>
          ${when(failure() !== '', html`<p>could not refresh: ${failure()}</p>`)}
        `,
        when(
          pending(),
          html`<p>loading people</p>`,
          html`<p>people error: ${failure()}</p>
            <button data-testid="retry-people" @click=${loadPeople}>retry</button>`,
        ),
      )}
      <button data-testid="refresh" @click=${loadPeople}>refresh</button>
    </section>
    <section data-testid="profile">
      ${when(
        state() === 'idle',
        html`<p>pick a person</p>`,
        when(
          state() === 'loading',
          html`<p>loading profile</p>`,
          when(
            state() === 'error',
            html`<p>profile error: ${profileError()}</p>
              <button data-testid="retry-profile" @click=${retryProfile}>retry</button>`,
            html`
              <label>name <input data-testid="name" value=${name()} disabled=${saving()} @input=${editName} /></label>
              <span data-testid="name-message">${nameMessage()}</span>
              <label>email <input data-testid="email" value=${email()} disabled=${saving()} @input=${editEmail} /></label>
              <span data-testid="email-message">${emailMessage()}</span>
              <p data-testid="changes">${dirty() ? 'unsaved changes' : 'no unsaved changes'}</p>
              <button data-testid="save" disabled=${!canSave()} @click=${save}>save</button>
              <button data-testid="reset" disabled=${saving()} @click=${reset}>reset</button>
              <p data-testid="status">${status()}</p>
            `,
          ),
        ),
      )}
    </section>
  `,
  onMount: () => {
    loadPeople();
  },
}));
