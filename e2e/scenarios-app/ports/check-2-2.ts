// S-check-2, rejected variant 2 (EFFECT_WRITES_OWN_SOURCE): an effect that writes a signal its computed reads
import { computed, defineComponent, effect, html, signal } from 'thane';

export const Check2V2 = defineComponent('rs-check-2-2', () => {
  const items = signal([1, 2]);
  const selected = signal<number | null>(1);
  const valid = computed(() => selected() !== null && items().includes(selected()!));
  effect(() => {
    if (!valid()) selected(null);
  });
  return html`<p @click=${items([2])}>${selected() ?? 'none'}</p>`;
});
