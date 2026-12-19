import { defineComponent, html, repeat, when } from 'thane';
import {
  canSave, dirty, typeEmail, typeName, email, emailMessage, loadPeople, loadProfile, name, nameMessage, people,
  peopleError, profileError, profileState, refreshError, reset, retryProfile, save, saving, selected, status,
} from './profile.store.js';

export const App = defineComponent(() => {
  loadPeople();
  return html`
    <section data-testid="people">
      ${when(
        people(),
        (list) => html`
          <div>
            <button data-testid="refresh" @click=${loadPeople()}>Refresh</button>
            <span>${refreshError() === '' ? '' : `could not refresh: ${refreshError()}`}</span>
            <ul>
              ${repeat(
                list,
                (person) => html`
                  <li
                    data-testid="person"
                    aria-current=${selected() === person.id ? 'true' : null}
                    @click=${loadProfile(person.id)}
                  >
                    ${person.name}
                  </li>
                `,
                { key: 'id' },
              )}
            </ul>
          </div>
        `,
        when(
          peopleError() === '',
          html`<p>loading people</p>`,
          html`<p>people error: ${peopleError()} <button data-testid="retry-people" @click=${loadPeople()}>Retry</button></p>`,
        ),
      )}
    </section>
    <section data-testid="profile">
      ${when(
        profileState() === 'none',
        html`<p>pick a person</p>`,
        when(
          profileState() === 'loading',
          html`<p>loading profile</p>`,
          when(
            profileState() === 'error',
            html`<p>profile error: ${profileError()} <button data-testid="retry-profile" @click=${retryProfile()}>Retry</button></p>`,
            html`
              <div>
                <input data-testid="name" value=${name()} disabled=${saving()} @input=${(e) => typeName((e.target as HTMLInputElement).value)} />
                <span data-testid="name-message">${nameMessage()}</span>
                <input data-testid="email" value=${email()} disabled=${saving()} @input=${(e) => typeEmail((e.target as HTMLInputElement).value)} />
                <span data-testid="email-message">${emailMessage()}</span>
                <p data-testid="changes">${dirty() ? 'unsaved changes' : 'no unsaved changes'}</p>
                <button data-testid="save" disabled=${!canSave()} @click=${save()}>Save</button>
                <button data-testid="reset" disabled=${saving()} @click=${reset()}>Reset</button>
                <p data-testid="status">${status()}</p>
              </div>
            `,
          ),
        ),
      )}
    </section>
  `;
});
