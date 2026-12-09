import { defineComponent, html } from 'thane';
import { priceLabel } from '../shared/store.js';

// Finding 6: an imported plain function called with no arguments is taken for a signal.
export const Finding6 = defineComponent('finding-6', () => {
  return html`<p class="f6-label">${priceLabel()}</p>`;
});
