import { computed, defineComponent, html, repeat, signal, when, type AsyncComputed } from 'thane';
import { later } from '../shared/async-store.js';
import { expose } from '../shared/expose.js';

type User = { id: number; name: string };

// A child that is given an async computed shows it the same way
const UserCard = defineComponent<{ user: AsyncComputed<User> }>(
  ({ props }) => html`
    ${when(props.user, (u) => html`<b class="ws-card-ready">${u.name}</b>`, {
      loading: html`<i class="ws-card-loading">Loading…</i>`,
      failed: html`<i class="ws-card-failed">Failed</i>`,
    })}
  `,
);

// when() over an async computed: `loading` until the first value is in, `ready` from then on and through every
// reload, `failed` while the latest run has failed and nothing it loaded answers what it asks. A reload that fails
// read the same thing again: `ready` stays, and `error()` says so. Whether it has loaded comes from the run, not
// from the value: a loaded null is ready. A state that is left out shows nothing, and a computed whose `when()`
// has no `failed` has its `error()` read somewhere else (THANE420).
export const WhenStates = defineComponent(() => {
  const id = signal(1);
  // Not a signal: the next run fails, and writing it starts none
  let failing = false;
  const user = computed(async (signal) => {
    const found = await later<User>({ id: id(), name: `user ${id()}` }, signal);
    if (failing) throw new Error('user is down');
    return found;
  });
  // A value that loads as null
  const nothing = computed(async (signal) => later<User | null>(null, signal));
  // Ready alone: nothing shows until it has loaded
  const plain = computed(async (signal) => later('plain', signal));
  // Fails the first time it runs, and loads the second
  let attempts = 0;
  const flaky = computed(async (signal) => {
    const attempt = ++attempts;
    await later(attempt, signal);
    if (attempt === 1) throw new Error('the first attempt failed');
    return `attempt ${attempt}`;
  });
  // One async computed for each row of a list
  const rows = [1, 2].map((n) => ({ id: n, label: computed(async (signal) => later(`row ${n}`, signal)) }));

  expose('whenStates', { id, fail: (on: boolean) => (failing = on), reload: () => user.reload() });
  return html`
    <section class="ws-user">
      ${when(user, (u) => html`<h1 class="ws-ready" class:stale=${user.loading()}>${u.name}</h1>`, {
        loading: html`<p class="ws-loading">Loading…</p>`,
        failed: html`<p class="ws-failed">
          <span class="ws-error">${String(user.error())}</span>
          <button class="ws-retry" @click=${user.reload()}>Retry</button>
        </p>`,
      })}
    </section>
    <p class="ws-told">${String(user.error() ?? '')}</p>
    <section class="ws-null">
      ${when(nothing, (n) => html`<p class="ws-null-ready">${n?.name ?? 'loaded null'}</p>`, {
        loading: html`<p class="ws-null-loading">Loading…</p>`,
      })}
    </section>
    <section class="ws-plain">${when(plain, html`<p class="ws-plain-ready">${plain()}</p>`)}</section>
    <p class="ws-left-out-error">${String(nothing.error() ?? plain.error() ?? '')}</p>
    <section class="ws-flaky">
      ${when(flaky, (f) => html`<p class="ws-flaky-ready">${f}</p>`, {
        loading: html`<p class="ws-flaky-loading">Loading…</p>`,
        failed: html`<button class="ws-flaky-retry" @click=${flaky.reload()}>Retry</button>`,
      })}
    </section>
    <ul class="ws-rows">
      ${repeat(
        rows,
        (row) => html`<li>${when(row.label, (label) => html`<b>${label}</b>`, { loading: html`<i>…</i>` })}</li>`,
        { key: 'id' },
      )}
    </ul>
    <section class="ws-card">${UserCard({ user })}</section>
  `;
});
