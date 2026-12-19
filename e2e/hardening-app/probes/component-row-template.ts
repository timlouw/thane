import { defineComponent, signal, html, repeat } from 'thane';
import { expose } from '../shared/expose.js';
import { HardeningProbeCard } from '../shared/probe-card.js';

// A row that is a component call with a template literal in its props.
export const HardeningComponentRowTemplate = defineComponent(() => {
  const rows = signal([
    { id: 1, label: 'a' },
    { id: 2, label: 'b' },
  ]);
  expose('componentRowTemplate', { rows });
  return html`<div class="component-row">
    ${repeat(rows(), (item) => HardeningProbeCard({ label: `x-${item.label}` }), { key: 'id' })}
  </div>`;
});
