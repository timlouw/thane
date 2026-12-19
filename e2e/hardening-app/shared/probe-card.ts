import { defineComponent, html } from 'thane';

/** A child component without lifecycle hooks (registered lean), whose setup returns its template alone. */
export const HardeningProbeCard = defineComponent<{ label: string }>(
  ({ props }) => html`<span class="card">${props.label}</span>`,
);
