import { defineComponent, signal, html, repeat } from 'thane';
import { HardeningKid } from '../shared/kid.js';

// A child component in a row whose props use the row index under a custom name.
export const HardeningIndexChildProps = defineComponent(() => {
  const items = signal(['x', 'y']);
  return html`<ul>
    ${repeat(items(), (it, i) => html`<li class="index-props-row">${HardeningKid({ label: it + i })}</li>`)}
  </ul>`;
});
