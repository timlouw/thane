import { defineComponent, html, repeat, when } from 'thane';
import { people, pick, picked } from './people.store.js';
import { ProfileForm } from './profile-form.component.js';

export const App = defineComponent(
  () => html`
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
                  <li>
                    <button
                      data-testid="person"
                      aria-current=${picked()[0]?.id === person.id ? 'true' : null}
                      @click=${pick(person.id)}
                    >${person.name}</button>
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
      ${repeat(picked(), (chosen) => ProfileForm({ id: chosen.id }), {
        key: 'id',
        empty: html`<p>pick a person</p>`,
      })}
    </section>
  `,
);
