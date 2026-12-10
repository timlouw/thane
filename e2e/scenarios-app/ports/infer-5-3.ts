// S-infer-5, rejected variant 3 (STALE_OWN_READ): a handler that reads a field of an object it has just written
import { defineComponent, html, signal } from 'thane';
import { log } from './prelude.js';

export const Infer5V3 = defineComponent('rs-infer-5-3', () => {
  const form = signal({ name: '', email: '' });
  const fill = () => {
    form({ ...form(), name: 'Ann' });
    log(form().name);
  };
  return html`<button @click=${fill}>${form().name}</button>`;
});
