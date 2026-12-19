import { css, defineComponent, html, signal } from 'thane';

export const AboutPage = defineComponent('pr-about', () => {
  const clicks = signal(0);
  return {
    template: html`
      <main>
        <h1 class="pr-about-title">About</h1>
        <button class="pr-count" @click=${clicks(clicks() + 1)}>Clicked ${clicks()}</button>
      </main>
    `,
    styles: css`
      .pr-about-title {
        color: rgb(4, 5, 6);
      }
    `,
  };
});
