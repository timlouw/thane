import { defineComponent, html } from 'thane';
import { user } from '../shared/store.js';

// Finding 1: a signal read into a setup variable is read once. The direct read beside it updates.
export const Finding1 = defineComponent('finding-1', () => {
  const name = user().name;
  return html`<div>
    <p class="f1-hoisted">${name}</p>
    <p class="f1-direct">${user().name}</p>
  </div>`;
});
