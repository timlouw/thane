import { computed, defineComponent, html, repeat, signal, when } from 'thane';
import { fetchPerson } from '../api.js';
import { people } from './people.store.js';
import { ProfileForm } from './profile-form.component.js';

export const App = defineComponent(() => {
  const picked = signal<number | null>(null);
  const person = computed(async () => {
    const id = picked();
    return id === null ? null : await fetchPerson(id);
  });
  // only the answer for the person picked last, and nothing while it is asked for
  const shown = computed(() => {
    const profile = person();
    if (person.loading() || person.error() || !profile) return undefined;
    return profile.id === picked() ? profile : undefined;
  });

  return html`
    <section data-testid="people">
      ${when(
        people(),
        html`
          <button data-testid="refresh" @click=${people.reload()}>Refresh</button>
          ${when(!people.loading() && people.error(), html`<p>could not refresh: ${people.error()?.message}</p>`)}
          <ul>
            ${repeat(
              people() ?? [],
              (row) => html`
                <li>
                  <button
                    data-testid="person"
                    aria-current=${picked() === row.id ? 'true' : null}
                    @click=${picked(row.id)}
                  >${row.name}</button>
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
        `,
        when(
          people.loading(),
          html`<p>loading people</p>`,
          html`
            <div>
              <p>people error: ${people.error()?.message}</p>
              <button data-testid="retry-people" @click=${people.reload()}>Retry</button>
            </div>
          `,
        ),
      )}
    </section>
    <section data-testid="profile">
      ${when(
        picked() === null,
        html`<p>pick a person</p>`,
        when(
          shown(),
          (profile) => html`${ProfileForm({ profile })}`,
          when(
            person.loading(),
            html`<p>loading profile</p>`,
            html`
              <div>
                <p>profile error: ${person.error()?.message}</p>
                <button data-testid="retry-profile" @click=${person.reload()}>Retry</button>
              </div>
            `,
          ),
        ),
      )}
    </section>
  `;
});
