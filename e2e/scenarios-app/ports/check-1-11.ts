// S-check-1, rejected variant 11 (IO_IN_FN): a function the view calls that also logs
import { defineComponent, html, signal } from 'thane';
import { log } from './prelude.js';

export const Check1V11 = defineComponent('rs-check-1-11', () => {
  const noisy = (v: number) => {
    log(v);
    return v;
  };
  const n = signal(1);
  return html`<p @click=${n(n() + 1)}>${noisy(n())}</p>`;
});
