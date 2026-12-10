// S-check-1, rejected variant 12 (REACTIVE_WRITE_IN_OWNED_SCOPE): a function made in the component's body that writes
import { defineComponent, html, signal } from 'thane';

export const Check1V12 = defineComponent('rs-check-1-12', () => {
  const n = signal(1);
  const reset = () => {
    n(0);
  };
  return html`<p @click=${reset}>${n()}</p>`;
});
