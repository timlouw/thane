import { computed, defineComponent, html, repeat, signal, when } from 'thane';
import { people } from './people.store.js';
import { ProfileForm } from './profile-form.component.js';

export const App = defineComponent(() => {
  const picked = signal<number | null>(null);
  // At most one form, keyed by the person: picking another destroys it and mounts a new one
  const forms = computed(() => {
    const id = picked();
    return id === null ? [] : [{ id }];
  });
  const nobody = html`<p>pick a person</p>`;

  return html`
    <section data-testid="people">
      ${when(
        people,
        html`
          <div>
            <ul>
              ${repeat(
                people() ?? [],
                (person) => html`
                  <li
                    data-testid="person"
                    aria-current=${picked() === person.id ? 'true' : null}
                    @click=${picked(person.id)}
                  >
                    ${person.name}
                  </li>
                `,
                { key: 'id' },
              )}
            </ul>
            <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
            ${when(people.error(), (error) => html`<p>could not refresh: ${error.message}</p>`)}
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
      ${repeat(forms(), (form) => ProfileForm({ id: form.id }), { key: 'id', empty: nobody })}
    </section>
  `;
});
