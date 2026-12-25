import { computed, defineComponent, html, repeat, when } from 'thane';
import { people, picks, pick } from './people.store.js';
import { ProfileEditor } from './profile-editor.component.js';

const empty = html`<p>pick a person</p>`;

export const App = defineComponent(() => {
  // A refresh that failed while the rows are shown; a first load that failed is the `failed` branch.
  const refreshError = computed(() => (people() !== undefined && !people.loading() ? people.error() : undefined));

  return {
    template: html`
      <main>
        <section data-testid="people">
          ${when(
            people,
            (list) => html`
              <ul>
                ${repeat(
                  list,
                  (person) => html`
                    <li
                      data-testid="person"
                      aria-current=${picks()[0]?.id === person.id ? 'true' : null}
                      @click=${() => pick(person.id)}
                    >
                      ${person.name}
                    </li>
                  `,
                  { key: 'id' },
                )}
              </ul>
            `,
            {
              loading: html`<p>loading people</p>`,
              failed: html`<p>people error: ${people.error()?.message}</p><button type="button" data-testid="retry-people" @click=${people.reload()}>Retry</button>`,
            },
          )}
          ${when(refreshError(), (error) => html`<p>could not refresh: ${error.message}</p>`)}
          <button type="button" data-testid="refresh" @click=${people.reload()}>Refresh</button>
        </section>
        <section data-testid="profile">
          ${repeat(picks(), (choice) => ProfileEditor({ id: choice.id }), { key: 'token', empty })}
        </section>
      </main>
    `,
  };
});
