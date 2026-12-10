// S-infer-5, rejected variant 1 (STALE_OWN_READ): a handler that reads a signal it has just written
import { defineComponent, html, signal } from 'thane';

export const Infer5V1 = defineComponent('rs-infer-5-1', () => {
  const count = signal(0);
  const seen = signal(0);
  const add = () => {
    count(count() + 1);
    seen(count());
  };
  return html`<button @click=${add}>${count()} ${seen()}</button>`;
});
