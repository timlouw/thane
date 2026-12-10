// S-infer-8, rejected variant 2 (STALE_NEXT_READ): an action that adds one to a signal and then waits, called twice
import { action, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const Infer8V2 = defineComponent('rs-infer-8-2', () => {
  const page = signal(1);
  const next = action(async () => {
    page(page() + 1);
    await ask(`p${page() + 1}`).catch(() => '');
  });
  return html`<button @click=${next()}>${page()}</button>${when(next.error(), html`<p>failed</p>`)}`;
});
