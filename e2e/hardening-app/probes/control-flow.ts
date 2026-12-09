import { defineComponent, signal, html, when, repeat } from 'thane';
import { expose } from '../shared/expose.js';
import { ProbeCard } from '../shared/probe-card.js';

// A conditional and a list in the shapes JavaScript writes with `?:`, `&&` and `.map()`: a when() with two
// branches, with one, and with another when() as its else-branch, and repeat() rows without a key (templates,
// and child components). And a ternary of text, which is a value: a text binding.
export const ControlFlow = defineComponent('hardening-control-flow', () => {
  const open = signal(false);
  const n = signal(0);
  const items = signal(['a', 'b']);
  expose('controlFlow', { open, n, items });
  return html`<div>
    <section class="flow-ternary">
      ${when(open(), html`<b class="flow-on">on ${n()}</b>`, html`<i class="flow-off">off</i>`)}
    </section>
    <section class="flow-and">${when(open(), html`<b class="flow-and-on">shown</b>`)}</section>
    <section class="flow-chain">
      ${when(n() > 2, html`<b>many</b>`, html`${when(n() > 0, html`<i>some</i>`, html`<u>none</u>`)}`)}
    </section>
    <ul class="flow-map">
      ${repeat(items(), (item, i) => html`<li class="flow-row">${i}:${item}</li>`)}
    </ul>
    <div class="flow-cards">${repeat(items(), (item) => ProbeCard({ label: item }))}</div>
    <p class="flow-text">${open() ? 'yes' : 'no'}</p>
  </div>`;
});
