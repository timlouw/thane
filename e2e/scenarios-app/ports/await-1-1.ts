// S-await-1, rejected variant 1 (AWAIT_IN_EXPRESSION): an await inside the expression an action writes
import { action, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const Await1V1 = defineComponent('rs-await-1-1', () => {
  const status = signal('');
  const place = action(async () => {
    try {
      status(`got ${await ask('checkout')}`);
    } catch {
      // as the scenario's program: nothing
    }
  });
  return html`<button @click=${place()}>place</button>
    <p>${status()}</p>
    ${when(place.error(), html`<p>failed</p>`)}`;
});
