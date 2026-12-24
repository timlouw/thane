import { defineComponent, html, repeat, signal, when } from 'thane';
import { people } from './people.store.js';
import { ProfileForm } from './profile-form.component.js';

type Pick = { id: number; turn: number };

export const App = defineComponent(() => {
  // At most one: a new turn for each pick, so the form is made anew
  const picks = signal<Pick[]>([]);
  let turns = 0;
  const pick = (id: number) => {
    if (picks()[0]?.id !== id) picks([{ id, turn: ++turns }]);
  };
  const nobody = html`<p>pick a person</p>`;

  return html`
    <section data-testid="people">
      ${when(
        people,
        html`
          <div>
            <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
            ${when(!people.loading() && people.error(), (error) => html`<p>could not refresh: ${error.message}</p>`)}
            <div>
              ${repeat(
                people() ?? [],
                (person) => html`
                  <button
                    type="button"
                    data-testid="person"
                    aria-current=${picks()[0]?.id === person.id ? 'true' : null}
                    @click=${pick(person.id)}
                  >${person.name}</button>
                `,
                { key: 'id' },
              )}
            </div>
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
      ${repeat(picks(), (picked) => ProfileForm({ id: picked.id }), { key: 'turn', empty: nobody })}
    </section>
  `;
});
