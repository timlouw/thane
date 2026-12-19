import { defineComponent, html } from 'thane';
import { flag, a, b } from '../shared/store.js';

// Finding 3, the branching helper: which store signal it reads depends on another one.
export const Finding3Ternary = defineComponent(() => {
  const picked = () => (flag() ? a() : b());
  return html`<p class="f3-picked">${picked()}</p>`;
});
