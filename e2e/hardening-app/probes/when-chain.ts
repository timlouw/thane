import { computed, defineComponent, html, signal, when } from 'thane';
import { expose } from '../shared/expose.js';

// A when() written as a branch of a when(): a chain of conditions, a chain in the then-branch whose inner branch
// reads its value, a when() as the body of a branch function, and an async computed shown as loading on every run
// and then by its state, and as a condition on its value, which keeps what loaded when a reload fails. The spec
// answers each run of the computed through `window.__probe`.
export const WhenChain = defineComponent('hardening-when-chain', () => {
  const step = signal<'a' | 'b' | 'c'>('a');
  const user = signal<{ name: string } | null>(null);
  const id = signal(1);
  const runs: { resolve: (value: string) => void; reject: (error: Error) => void }[] = [];
  const answer = computed(async () => {
    const asked = id();
    const value = await new Promise<string>((resolve, reject) => runs.push({ resolve, reject }));
    return `${value} ${asked}`;
  });
  expose('whenChain', {
    step,
    user,
    id,
    reload: () => answer.reload(),
    settle: (value: string) => runs.at(-1)?.resolve(value),
    fail: (message: string) => runs.at(-1)?.reject(new Error(message)),
  });
  // prettier-ignore
  return html`<div>
    <p class="wc-chain">${when(step() === 'a', html`<b>A</b>`, when(step() === 'b', html`<i>B</i>`, html`<u>C</u>`))}</p>
    <p class="wc-then">${when(step() !== 'c', when(user(), (u) => html`<b>${u.name}</b>`, html`<i>nobody</i>`), html`<u>off</u>`)}</p>
    <p class="wc-body">${when(user(), (u) => when(u.name.length > 3, html`<b>${u.name}</b>`, html`<i>${u.name}!</i>`), html`<u>nobody</u>`)}</p>
    <p class="wc-async">${when(answer.loading(), html`<i>loading ${id()}</i>`, when(answer, (loaded) => html`<b>${loaded}</b>`, { failed: html`<u>${answer.error()?.message}</u>` }))}</p>
    <p class="wc-kept">${when(answer(), (loaded) => html`<b>${loaded}</b>`, when(answer.error(), (error) => html`<u>${error.message}</u>`, html`<i>first</i>`))}</p>
    <p class="wc-note">${when(answer() && answer.error(), (error) => html`<u>not refreshed: ${error.message}</u>`)}</p>
  </div>`;
});
