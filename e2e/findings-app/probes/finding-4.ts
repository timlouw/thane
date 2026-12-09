import { defineComponent, signal, html } from 'thane';
import { expose } from '../shared/expose.js';

// Finding 4, the reference case: the same helper over a signal the component declares is followed.
export const Finding4 = defineComponent('finding-4', () => {
  const local = signal(1);
  const localTotal = () => local() * 3;
  expose('finding4', { local });
  return html`<p class="f4-total">${localTotal()}</p>`;
});
