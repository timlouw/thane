import { computed, defineComponent, html, repeat, signal, when } from 'thane';
import { people } from './people.store.js';
import { ProfileForm } from './profile-form.component.js';

export const App = defineComponent(() => {
  const picked = signal<number | undefined>(undefined);
  // One form for each pick: picking another person destroys the form and everything in it
  const forms = computed(() => {
    const id = picked();
    return id === undefined ? [] : [id];
  });

  return html`
    <section data-testid="people">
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
                    aria-current=${picked() === person.id ? 'true' : null}
                    @click=${picked(person.id)}
                  >
                    ${person.name}
                  </button>
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
          <button type="button" data-testid="refresh" @click=${people.reload()}>Refresh</button>
          ${when(people.error(), (error) => html`<p>could not refresh: ${error.message}</p>`)}
        `,
        {
          loading: html`<p>loading people</p>`,
          failed: html`
            <p>people error: ${people.error()?.message}</p>
            <button type="button" data-testid="retry-people" @click=${people.reload()}>Retry</button>
          `,
        },
      )}
    </section>
    <section data-testid="profile">
      ${repeat(forms(), (id) => ProfileForm({ id }), { key: (id) => id, empty: html`<p>pick a person</p>` })}
    </section>
  `;
});
