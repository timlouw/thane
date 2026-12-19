import { defineComponent, signal, html, repeat } from 'thane';
import { HardeningKid } from '../shared/kid.js';
import { destroyRowsTick } from '../shared/store.js';

// Component-level rows subscribe to a store signal and mount a child component;
// destroying the component must release both.
export const HardeningDestroyRows = defineComponent(() => {
  const items = signal([
    { id: 1, n: 'a' },
    { id: 2, n: 'b' },
  ]);
  return html`<ul>
    ${repeat(
      items(),
      (it) =>
        html`<li class="destroy-row"
          ><span class="destroy-m">${it.n}-${destroyRowsTick()}</span>${HardeningKid({ label: it.n })}</li
        >`,
      { key: 'id' },
    )}
  </ul>`;
});
