import { defineComponent, html } from 'thane';

// Whitespace inside <pre> in a component template.
export const HardeningPreWhitespace = defineComponent(
  () =>
    // prettier-ignore
    html`<pre class="whitespace-pre">line1
    line2</pre>`,
);
