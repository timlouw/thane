// S-core-1, rejected variant 3 (C-1): two equations that each read the other
import { computed, defineComponent, html, type ReadonlySignal } from 'thane';

export const Core1V3 = defineComponent('rs-core-1-3', () => {
  const a: ReadonlySignal<number> = computed(() => b() + 1);
  const b: ReadonlySignal<number> = computed(() => a() + 1);
  return html`<p>${a()}</p>`;
});
