import { defineComponent, html, repeat, signal, when } from 'thane';
import { people } from './people.store.js';
import { ProfileForm } from './profile-form.component.js';

export const App = defineComponent(() => {
  const picked = signal<number | null>(null);

  return html`
    <section data-testid="people">
      ${when(
        people,
        html`
          <div>
            <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
            ${when(people.error(), (error) => html`<p>could not refresh: ${error.message}</p>`)}
            <ul>
              ${repeat(
                people() ?? [],
                (person) => html`
                  <li data-testid="person" aria-current=${picked() === person.id ? 'true' : null} @click=${picked(person.id)}>
                    ${person.name}
                  </li>
                `,
                { key: 'id' },
              )}
            </ul>
          </div>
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
    </section>
    <section data-testid="profile">
      ${when(
        picked() === null,
        html`<div><p>pick a person</p><p data-testid="status"></p></div>`,
        html`
          <div>
            ${repeat(
              [picked() ?? 0],
              (id) => ProfileForm({ id }),
              { key: (id) => id },
            )}
          </div>
        `,
      )}
    </section>
  `;
});
