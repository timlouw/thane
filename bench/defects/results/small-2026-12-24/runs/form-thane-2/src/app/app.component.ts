import { defineComponent, html, repeat, when } from 'thane';
import {
  busy,
  canSave,
  changed,
  current,
  editEmail,
  editName,
  emailField,
  emailMessage,
  fetched,
  nameField,
  nameMessage,
  people,
  pick,
  picked,
  reset,
  save,
  status,
  submit,
} from './profiles.store.js';

export const App = defineComponent(() => ({
  template: html`
    <section data-testid="people">
      ${when(people() === undefined && people.loading(), html`<p>loading people</p>`)}
      ${when(people.error(), (error) =>
        when(
          people() === undefined && !people.loading(),
          html`<p>people error: ${error.message}</p>
            <button data-testid="retry-people" @click=${people.reload()}>Retry</button>`,
        ),
      )}
      ${when(people.error(), (error) =>
        when(
          people() !== undefined && !people.loading(),
          html`<p>could not refresh: ${error.message}</p>`,
        ),
      )}
      ${when(
        people(),
        (list) => html`<ul>
          ${repeat(
            list,
            (person) => html`<li
              data-testid="person"
              aria-current=${picked() === person.id ? 'true' : null}
              @click=${pick(person.id)}
            >
              ${person.name}
            </li>`,
            { key: 'id' },
          )}
        </ul>`,
      )}
      <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
    </section>

    <section data-testid="profile">
      ${when(picked() === null, html`<p>pick a person</p>`)}
      ${when(picked() !== null && fetched.loading(), html`<p>loading profile</p>`)}
      ${when(fetched.error(), (error) =>
        when(
          picked() !== null && !fetched.loading(),
          html`<p>profile error: ${error.message}</p>
            <button data-testid="retry-profile" @click=${fetched.reload()}>Retry</button>`,
        ),
      )}
      ${when(
        current() !== null && !fetched.loading(),
        html`<div>
          <label>Name <input data-testid="name" bind:value=${nameField} disabled=${busy()} @input=${editName} /></label>
          <span data-testid="name-message">${nameMessage()}</span>
          <label>Email <input data-testid="email" bind:value=${emailField} disabled=${busy()} @input=${editEmail} /></label>
          <span data-testid="email-message">${emailMessage()}</span>
          <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
          <button data-testid="save" disabled=${!canSave()} @click=${submit}>Save</button>
          <button data-testid="reset" disabled=${busy()} @click=${reset}>Reset</button>
          ${when(save.error(), (error) => html`<span hidden>${error.message}</span>`)}
        </div>`,
      )}
      <p data-testid="status">${status()}</p>
    </section>
  `,
}));
