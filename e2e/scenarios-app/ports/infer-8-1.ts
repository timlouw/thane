// S-infer-8, rejected variant 1 (STALE_NEXT_READ): a handler that writes a counter and calls an action, clicked twice
import { action, computed, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const Infer8V1 = defineComponent('rs-infer-8-1', () => {
  const seq = signal(0);
  const cards = computed(async (signal) => ask('cards', signal));
  const add = action(async (id: number) => {
    cards.optimistic((shown) => `${shown ?? ''}/${id}`);
    await ask(`add${id}`).catch(() => '');
  });
  const mint = () => {
    const n = seq() + 1;
    seq(n);
    add(n);
  };
  return html`
    <button @click=${mint}>${seq()}:${cards()}</button>
    ${when(cards.error() || add.error(), html`<p>error</p>`)}
  `;
});
