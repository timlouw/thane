import { css, defineComponent, html } from 'thane';

export const LaterPage = defineComponent('pa-later', () => ({
  template: html`<h1 class="pa-later-title">Later</h1>`,
  styles: css`
    .pa-later-title {
      color: rgb(13, 14, 15);
    }
  `,
}));
