import { defineComponent, html, repeat, when } from 'thane';
import {
  canSave, dirty, editEmail, editName, email, emailMessage, name, nameMessage, people, pick, pickedId,
  profile, reset, save, saving, status,
} from './profile.store.js';

export const App = defineComponent(() => {
  return html`
    <section data-testid="people">
      ${when(people.loading() && people() === undefined, html`<p>loading people</p>`)}
      ${when(
        !people.loading() && people() === undefined && people.error(),
        (e) => html`<p>people error: ${e.message}</p><button data-testid="retry-people" @click=${people.reload()}>retry</button>`,
      )}
      ${when(
        !people.loading() && people() !== undefined && people.error(),
        (e) => html`<p>could not refresh: ${e.message}</p>`,
      )}
      <button data-testid="refresh" @click=${people.reload()}>refresh</button>
      <ul>
        ${repeat(
          people() ?? [],
          (p) => html`<li data-testid="person" aria-current=${pickedId() === p.id ? 'true' : null} @click=${pick(p.id)}>${p.name}</li>`,
          { key: 'id' },
        )}
      </ul>
    </section>
    <section data-testid="profile">
      ${when(pickedId() === null, html`<p>pick a person</p>`)}
      ${when(pickedId() !== null && profile.loading(), html`<p>loading profile</p>`)}
      ${when(
        pickedId() !== null && !profile.loading() && profile.error(),
        (e) => html`<p>profile error: ${e.message}</p><button data-testid="retry-profile" @click=${profile.reload()}>retry</button>`,
      )}
      ${when(
        pickedId() !== null && !profile.loading() && !profile.error() && profile() !== undefined,
        html`
          <div>
            <input data-testid="name" value=${name()} disabled=${saving()} @input=${(e) => editName(e.currentTarget.value)} />
            <span data-testid="name-message">${nameMessage()}</span>
          </div>
          <div>
            <input data-testid="email" value=${email()} disabled=${saving()} @input=${(e) => editEmail(e.currentTarget.value)} />
            <span data-testid="email-message">${emailMessage()}</span>
          </div>
          <p data-testid="changes">${dirty() ? 'unsaved changes' : 'no unsaved changes'}</p>
          <button data-testid="save" disabled=${!canSave()} @click=${save()}>save</button>
          <button data-testid="reset" disabled=${saving()} @click=${reset}>reset</button>
          <p data-testid="status">${status()}</p>
        `,
      )}
    </section>
  `;
});
