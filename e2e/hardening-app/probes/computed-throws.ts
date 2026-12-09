import { defineComponent, signal, computed, html } from 'thane';
import { expose } from '../shared/expose.js';

// A computed whose function throws once `count` is negative, shown by a binding. A binding is given a value,
// so it keeps the last one there was, and the error is reported after the notification: it was dropped, and the
// page said nothing.
export const ComputedThrows = defineComponent('hardening-computed-throws', () => {
  const count = signal(1);
  const half = computed(() => {
    if (count() < 0) throw new Error(`negative: ${count()}`);
    return count() / 2;
  });
  expose('computedThrows', { count });
  return html`<p class="ct-half">${half()}</p>`;
});
