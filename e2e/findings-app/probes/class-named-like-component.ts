import { css, defineComponent, html } from 'thane';

// A component whose template has an element with a class of the component's own name, as a card or a badge is written,
// in a parent that has one of that class too. `:host` is the component's element, and neither of theirs.
const PriceTag = defineComponent(() => ({
  template: html`<b class="price-tag">9.95</b>`,
  styles: css`
    :host {
      display: block;
      padding: 7px;
    }
    .price-tag {
      color: rgb(31, 32, 33);
    }
  `,
}));

export const FindingsClassNamedLikeComponent = defineComponent(
  () => html`
    <section class="cn-parent">
      ${PriceTag({})}
      <i class="price-tag">of the parent</i>
    </section>
  `,
);
