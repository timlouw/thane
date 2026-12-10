// S-check-2, rejected variant 1 (EFFECT_WRITES_OWN_SOURCE): an effect that clamps the signal it reads
import { defineComponent, effect, html, signal } from 'thane';

export const Check2V1 = defineComponent('rs-check-2-1', () => {
  const count = signal(0);
  effect(() => {
    if (count() > 10) count(10);
  });
  return html`<p @click=${count(count() + 6)}>${count()}</p>`;
});
