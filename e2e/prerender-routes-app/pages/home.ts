import { css, defineComponent, html, signal } from 'thane';

export const HomePage = defineComponent('pa-home', () => {
  const name = signal('');
  return {
    template: html`
      <h1 class="pa-title">Routes alone</h1>
      <input class="pa-name" name="name" bind:value=${name} />
      <output class="pa-name-out">${name()}</output>
      <a class="pa-to-later" href="/later">Later</a>
    `,
    styles: css`
      .pa-title {
        color: rgb(10, 11, 12);
      }
    `,
  };
});

export const NotFoundPage = defineComponent('pa-not-found', () => html`<p class="pa-missing">No such page</p>`);
