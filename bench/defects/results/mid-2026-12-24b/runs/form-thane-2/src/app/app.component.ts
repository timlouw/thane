import { css, defineComponent, html, repeat, when } from 'thane';
import {
  busy,
  canSave,
  changed,
  edit,
  emailMessage,
  form,
  nameMessage,
  people,
  picked,
  pickPerson,
  profile,
  reset,
  save,
  status,
} from './profile.store.js';

export const App = defineComponent(() => ({
  template: html`
    <section data-testid="people">
      <h2>People</h2>
      <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
      ${when(
        people,
        html`
          <ul>
            ${repeat(
              people() ?? [],
              (person) => html`
                <li>
                  <button
                    type="button"
                    data-testid="person"
                    aria-current=${picked()?.id === person.id ? 'true' : null}
                    @click=${pickPerson(person.id)}
                  >${person.name}</button>
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
        {
          loading: html`<p>loading people</p>`,
          failed: html`
            <div>
              <p>people error: ${people.error()?.message}</p>
              <button data-testid="retry-people" @click=${people.reload()}>Retry</button>
            </div>
          `,
        },
      )}
      ${when(
        people() !== undefined && people.error(),
        html`<p>could not refresh: ${people.error()?.message}</p>`,
      )}
    </section>
    <section data-testid="profile">
      <h2>Profile</h2>
      ${when(
        picked() === null,
        html`<p>pick a person</p>`,
        when(
          profile.loading(),
          html`<p>loading profile</p>`,
          when(
            profile.error(),
            html`
              <div>
                <p>profile error: ${profile.error()?.message}</p>
                <button data-testid="retry-profile" @click=${profile.reload()}>Retry</button>
              </div>
            `,
            when(
              form(),
              (current) => html`
                <form novalidate @submit.prevent=${save()}>
                  <label>
                    Name
                    <input
                      data-testid="name"
                      value=${current.name}
                      disabled=${busy()}
                      @input=${(e) => edit('name', e.currentTarget.value)}
                    />
                  </label>
                  <p data-testid="name-message">${nameMessage()}</p>
                  <label>
                    Email
                    <input
                      data-testid="email"
                      value=${current.email}
                      disabled=${busy()}
                      @input=${(e) => edit('email', e.currentTarget.value)}
                    />
                  </label>
                  <p data-testid="email-message">${emailMessage()}</p>
                  <p data-testid="changes">${changed() ? 'unsaved changes' : 'no unsaved changes'}</p>
                  <button data-testid="save" disabled=${!canSave()}>Save</button>
                  <button type="button" data-testid="reset" disabled=${busy()} @click=${reset()}>Reset</button>
                </form>
              `,
            ),
          ),
        ),
      )}
      <p data-testid="status">${status()}</p>
    </section>
  `,
  styles: css`
    [aria-current='true'] {
      font-weight: bold;
    }
  `,
}));
