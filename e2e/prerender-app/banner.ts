import { css, defineComponent, html } from 'thane';

/** A second component of the page, mounted into an element of its own before the shell */
export const Banner = defineComponent('pr-banner', () => ({
  template: html`<p class="pr-banner-text">Banner</p>`,
  styles: css`
    .pr-banner-text {
      color: rgb(7, 8, 9);
    }
  `,
}));
