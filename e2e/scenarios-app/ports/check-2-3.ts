// S-check-2, rejected variant 3 (EFFECT_WRITES_OWN_SOURCE): an effect that adds one to the signal it reads
import { defineComponent, effect, html, signal } from 'thane';

export const Check2V3 = defineComponent('rs-check-2-3', () => {
  const n = signal(0);
  effect(() => {
    try {
      n(n() + 1);
    } catch {
      // as the scenario's program: nothing
    }
  });
  return html`<p>${n()}</p>`;
});
