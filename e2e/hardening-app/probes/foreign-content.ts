import { defineComponent, html, repeat, signal, when } from 'thane';
import type { Fragment } from 'thane';
import { expose } from '../shared/expose.js';
import { HardeningArrow } from '../shared/arrow.js';

const SlotIcon = defineComponent<{ icon: Fragment }>(({ props }) => html`<svg class="fc-slot">${props.icon}</svg>`);

// Rows, branches, fragments and slots that stand in an <svg> or a <math> are elements of SVG and MathML, and the
// ones in a <foreignObject> are HTML.
export const HardeningForeignContent = defineComponent(() => {
  const open = signal(true);
  const size = signal(1);
  const items = signal(['a', 'b']);
  expose('foreignContent', { open, size, items });
  const dot = html`<circle r=${size()} />`;
  return html`<div>
    <svg class="fc-rows">
      ${repeat(items(), (item) => html`<g id=${item}>${when(open(), html`<rect width=${size()} />`)}</g>`, {
        empty: html`<text>none</text>`,
      })}
    </svg>
    <svg class="fc-branch">
      ${when(open(), html`<line x1=${size()} /><path d="M0" />`, html`<ellipse rx=${size()} />`)}
    </svg>
    <svg class="fc-text">
      <text>${when(open(), html`size <tspan>${size()}</tspan>`)}</text>
    </svg>
    <svg class="fc-fragments">${dot}${HardeningArrow}</svg>
    ${SlotIcon({ icon: html`<path d="M1" stroke-width=${size()} />` })}
    <svg class="fc-html">
      <foreignObject>${when(open(), html`<p class=${`s${size()}`}>${size()}</p>`)}</foreignObject>
    </svg>
    <math class="fc-math">${repeat(items(), (item) => html`<mi>${item}</mi>`)}${when(open(), html`<mn>1</mn>`)}</math>
  </div>`;
});
