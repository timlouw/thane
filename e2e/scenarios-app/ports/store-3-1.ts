// S-store-3, rejected variant 1 (UNSTABLE_LIST_IDENTITY): a list of records made anew on each change, with no key
import { computed, defineComponent, html, repeat, signal } from 'thane';

export const Store3V1 = defineComponent('rs-store-3-1', () => {
  const rows = signal([
    { id: 1, name: 'a' },
    { id: 2, name: 'b' },
  ]);
  const view = computed(() => rows().map((r) => ({ id: r.id, name: `${r.name}!` })));
  const rename = () =>
    rows([
      { id: 1, name: 'a' },
      { id: 2, name: 'c' },
    ]);
  return html`<div @click=${rename}>${repeat(view(), (r) => html`<p>${r.name}</p>`)}</div>`;
});
