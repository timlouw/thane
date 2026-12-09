import { defineComponent, html } from 'thane';
import { price, fmt } from '../shared/store.js';

// Finding 5: an imported helper's own signal read (`currency()` inside `fmt`) is invisible to the binding.
export const Finding5 = defineComponent('finding-5', () => {
  return html`<p class="f5-formatted">${fmt(price())}</p>`;
});
