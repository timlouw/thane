import { defineComponent, signal, html, when, repeat } from 'thane';
import { expose } from '../shared/expose.js';
import { HardeningProbeCard } from '../shared/probe-card.js';

// A repeat() whose row is a child component, inside a when() that starts hidden.
export const HardeningComponentRowsInWhen = defineComponent(() => {
  const show = signal(false);
  const items = signal(['x', 'y']);
  expose('componentRowsInWhen', { show });
  return html`<section>
    ${when(
      show(),
      html`<div class="component-rows-when">
        <ul>
          ${repeat(items(), (i) => HardeningProbeCard({ label: i }))}
        </ul>
      </div>`,
    )}
  </section>`;
});
