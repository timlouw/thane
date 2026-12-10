// S-infer-5, rejected variant 2 (STALE_OWN_READ): an action that compares, after its await, a signal it wrote before it
import { action, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const Infer5V2 = defineComponent('rs-infer-5-2', () => {
  const seq = signal(0);
  const busy = signal(false);
  const save = action(async () => {
    const n = seq() + 1;
    seq(n);
    busy(true);
    try {
      await ask(`save${n}`);
    } catch {
      // as the scenario's program: nothing
    }
    if (seq() === n) busy(false);
  });
  return html`
    <button @click=${save()}>${seq()} ${busy() ? 'busy' : 'idle'}</button>
    ${when(save.error(), html`<p>failed</p>`)}
  `;
});
