import { css, defineComponent, html, signal } from 'thane';

export const PrAbout = defineComponent(() => {
  const clicks = signal(0);
  return {
    template: html`
      <main>
        <h1 class="pr-about-title">About</h1>
        <button class="pr-count" @click=${clicks(clicks() + 1)}>Clicked ${clicks()}</button>
        <div style="height: 3000px"></div>
        <p class="pr-more" id="more">More</p>
      </main>
    `,
    styles: css`
      .pr-about-title {
        color: rgb(4, 5, 6);
      }
    `,
  };
});
