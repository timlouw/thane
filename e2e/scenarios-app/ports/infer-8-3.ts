// S-infer-8, rejected variant 3 (STALE_NEXT_READ): a counter written from itself beside a plain read of it
import { action, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const Infer8V3 = defineComponent('rs-infer-8-3', () => {
  const seq = signal(0);
  const cards = signal('');
  const add = action(async (id: number) => {
    await ask(`add${id}`).catch(() => '');
    cards(`${cards()}/${id}`);
  });
  const mint = () => {
    const n = seq() + 1;
    seq(seq() + 1);
    add(n);
  };
  return html`<button @click=${mint}>${seq()}:${cards()}</button>${when(add.error(), html`<p>failed</p>`)}`;
});
