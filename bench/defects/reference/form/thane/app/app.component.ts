// The reference profile form in Thane. The list and the profile are async computeds: the profile follows the pick,
// so the answer of an earlier pick is dropped, and the list is read again without touching the form. What is typed
// is a linked() of the profile as last loaded or saved (`base`): it holds what the user types until `base`
// changes, which a new pick or an accepted save does. A save belongs to the pick it was made in: its answer
// changes the form only while that pick is the one shown.
import { action, batch, computed, defineComponent, effect, html, linked, repeat, signal, when } from 'thane';
import { type Profile, type SaveResult, fetchPeople, fetchPerson, savePerson } from '../api.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const nameCheck = (name: string): string | undefined => (name.trim() === '' ? 'name is required' : undefined);
const emailCheck = (email: string): string | undefined =>
  email.trim() === '' ? 'email is required' : EMAIL.test(email) ? undefined : 'email is not valid';

export const App = defineComponent(() => {
  const people = computed(async () => fetchPeople());

  const picked = signal<number | undefined>(undefined);
  /** counts the picks, so that picking the person shown again loads them again */
  const pickNo = signal(0);
  const profile = computed(async () => {
    const id = picked();
    pickNo();
    return id === undefined ? null : fetchPerson(id);
  });
  const pick = (id: number) =>
    batch(() => {
      picked(id);
      pickNo(pickNo() + 1);
    });

  /** the profile as last loaded or saved */
  const base = linked<Profile | null>(() => profile() ?? null);
  const name = linked(() => base()?.name ?? '');
  const email = linked(() => base()?.email ?? '');
  // The server's message for a field, until that field is edited
  const nameRefused = linked<string | undefined>(() => (name(), undefined));
  const emailRefused = linked<string | undefined>(() => (email(), undefined));
  const nameMessage = computed(() => nameRefused() ?? nameCheck(name()));
  const emailMessage = computed(() => emailRefused() ?? emailCheck(email()));
  const unsaved = computed(() => name() !== (base()?.name ?? '') || email() !== (base()?.email ?? ''));

  /** the pick whose save is in the air */
  const savingPick = signal<number | undefined>(undefined);
  const saving = computed(() => savingPick() === pickNo());
  const canSave = computed(() => !saving() && unsaved() && !nameMessage() && !emailMessage());
  /** what the status reads after a save has answered, until a field is edited or another person is picked */
  const outcome = linked(() => (name(), email(), pickNo(), ''));

  const save = action(async () => {
    const id = picked();
    const mine = pickNo();
    if (id === undefined) return;
    savingPick(mine);
    outcome('');
    let result: SaveResult;
    try {
      result = await savePerson(id, name(), email());
    } catch (thrown) {
      // A failure of the pick shown is the action's error (below); one of an earlier pick shows nowhere
      if (pickNo() === mine) throw thrown;
      return;
    } finally {
      if (savingPick() === mine) savingPick(undefined);
    }
    if (result.ok) people.reload();
    if (pickNo() !== mine) return;
    if (result.ok) {
      base(result.person);
      outcome('saved');
    } else {
      nameRefused(result.errors.name);
      emailRefused(result.errors.email);
      outcome('please fix the marked fields');
    }
  });
  // A failed save shows in the status until a field is edited or another person is picked
  effect(() => {
    const failed = save.error();
    if (failed) outcome(`could not save: ${failed.message}`);
  });
  const reset = () =>
    batch(() => {
      name(base()?.name ?? '');
      email(base()?.email ?? '');
      nameRefused(undefined);
      emailRefused(undefined);
      outcome('');
    });

  return html`
    <section data-testid="people">
      <button data-testid="refresh" @click=${people.reload()}>refresh</button>
      ${when(
        people(),
        (list) => html`
          <ul>
            ${repeat(
              list,
              (person) => html`
                <li
                  data-testid="person"
                  aria-current=${person.id === picked() ? 'true' : undefined}
                  @click=${pick(person.id)}
                >
                  ${person.name}
                </li>
              `,
              { key: 'id' },
            )}
          </ul>
          ${when(people.error(), (error) => html`<p>could not refresh: ${error.message}</p>`)}
        `,
        when(
          people.loading(),
          html`<p>loading people</p>`,
          html`<p>
            people error: ${people.error()?.message}
            <button data-testid="retry-people" @click=${people.reload()}>retry</button>
          </p>`,
        ),
      )}
    </section>
    <section data-testid="profile">
      ${when(
        picked() === undefined,
        html`<p>pick a person</p>`,
        when(
          profile.loading(),
          html`<p>loading profile</p>`,
          when(
            profile,
            html`
              <label>Name <input data-testid="name" bind:value=${name} disabled=${saving()} /></label>
              <p data-testid="name-message">${nameMessage() ?? ''}</p>
              <label>Email <input data-testid="email" bind:value=${email} disabled=${saving()} /></label>
              <p data-testid="email-message">${emailMessage() ?? ''}</p>
              <p data-testid="changes">${unsaved() ? 'unsaved changes' : 'no unsaved changes'}</p>
              <button data-testid="save" disabled=${!canSave()} @click=${save()}>Save</button>
              <button data-testid="reset" disabled=${saving()} @click=${reset}>Reset</button>
              <p data-testid="status">${saving() ? 'saving' : outcome()}</p>
            `,
            {
              failed: html`<p>
                profile error: ${profile.error()?.message}
                <button data-testid="retry-profile" @click=${profile.reload()}>retry</button>
              </p>`,
            },
          ),
        ),
      )}
    </section>
  `;
});
