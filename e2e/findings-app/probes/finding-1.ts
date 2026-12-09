import { computed, defineComponent, html } from 'thane';
import { user } from '../shared/store.js';

// Finding 1: a signal read into a setup variable (`const name = user().name`, then `${name}`) is read once. The
// build refuses it (THANE417; src/compiler/findings.test.ts builds it). These are the two forms it points to:
// the read where the template shows it, and a computed.
export const Finding1 = defineComponent('finding-1', () => {
  const name = computed(() => user().name);
  return html`<div>
    <p class="f1-computed">${name()}</p>
    <p class="f1-direct">${user().name}</p>
  </div>`;
});
