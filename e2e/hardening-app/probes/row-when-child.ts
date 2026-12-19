import { defineComponent, signal, html, when, repeat } from 'thane';
import { HardeningProbeCard } from '../shared/probe-card.js';

// A child component inside a when() inside a repeat() row.
export const HardeningRowWhenChild = defineComponent(() => {
  const rows = signal([{ id: 1 }]);
  const show = signal(true);
  // prettier-ignore
  return html`<ul>
      ${repeat(
        rows(),
        (r) => html`<li class="when-child-row" data-row=${r.id}>${when(show(), html`<div>${HardeningProbeCard({ label: 'row-card' })}</div>`)}</li>`, { key: "id" },
      )}
    </ul>`;
});
