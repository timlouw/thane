// S-check-1, rejected variant 10 (ACTION_CALLED_IN_OWNED_SCOPE): an equation that calls a function which writes
import { computed, defineComponent, html, signal } from 'thane';

export const Check1V10 = defineComponent('rs-check-1-10', () => {
  const n = signal(1);
  const bump = () => n(n() + 1);
  const x = computed(() => bump());
  return html`<p>${x()} ${n()}</p>`;
});
