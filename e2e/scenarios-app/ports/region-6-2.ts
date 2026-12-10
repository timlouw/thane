// S-region-6, rejected variant 2 (E-9): a function that makes a signal, called in the view
import { defineComponent, html, signal } from 'thane';

export const Region6V2 = defineComponent('rs-region-6-2', () => {
  const counter = (base: number) => {
    const extra = signal(0);
    return base + extra();
  };
  const n = signal(1);
  return html`<p @click=${n(n() + 1)}>${counter(n())}</p>`;
});
