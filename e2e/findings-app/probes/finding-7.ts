import { defineComponent, computed, effect, html } from 'thane';
import { countCall } from '../shared/expose.js';
import { price } from '../shared/store.js';

// Finding 7 (fixed in round 4): an effect and a computed created in setup go when the component is destroyed.
export const Finding7 = defineComponent('finding-7', () => {
  effect(() => {
    price();
    countCall('finding7', 'effect');
  });
  const scaled = computed(() => {
    countCall('finding7', 'computed');
    return price() * 100;
  });
  return html`<p class="f7-scaled">${scaled()}</p>`;
});
