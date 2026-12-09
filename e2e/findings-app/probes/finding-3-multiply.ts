import { defineComponent, html } from 'thane';
import { price } from '../shared/store.js';

// Finding 3: a helper the component declares, reading a signal imported from a store, is not followed.
export const Finding3Multiply = defineComponent('finding-3-multiply', () => {
  const total = () => price() * 3;
  return html`<p class="f3-total">${total()}</p>`;
});
