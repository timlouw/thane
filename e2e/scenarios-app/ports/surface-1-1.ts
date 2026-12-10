// S-surface-1, rejected variant 1 (IO-2): an equation that logs
import { computed, defineComponent, html, signal } from 'thane';
import { log } from './prelude.js';

export const Surface1V1 = defineComponent('rs-surface-1-1', () => {
  const n = signal(1);
  const m = computed(() => {
    log(n());
    return n();
  });
  return html`<p @click=${n(n() + 1)}>${m()}</p>`;
});
