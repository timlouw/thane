// S-check-1, rejected variant 2 (CYCLE): two equations that read each other in branches no run takes together
import { computed, defineComponent, html, signal, type ReadonlySignal } from 'thane';

export const Check1V2 = defineComponent('rs-check-1-2', () => {
  const m = signal(true);
  const a: ReadonlySignal<number> = computed(() => (m() ? b() : 1));
  const b: ReadonlySignal<number> = computed(() => (m() ? 2 : a()));
  return html`<p @click=${m(!m())}>${a()} ${b()}</p>`;
});
