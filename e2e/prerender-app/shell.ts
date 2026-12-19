import { css, defineComponent, html, signal } from 'thane';

/** How often the shell was set up in this page: once, whatever the page came with */
const setups = signal(0);

export const Shell = defineComponent('pr-shell', () => {
  const query = signal('');
  setups(setups() + 1);
  return {
    template: html`
      <nav class="pr-nav">
        <a class="pr-to-home" href="/">Home</a>
        <a class="pr-to-about" href="/about">About</a>
        <a class="pr-to-user" href="/users/7">User 7</a>
        <input class="pr-query" name="query" bind:value=${query} />
        <output class="pr-query-out">${query()}</output>
        <output class="pr-setups">${setups()}</output>
      </nav>
      <router-outlet></router-outlet>
    `,
    styles: css`
      .pr-nav {
        color: rgb(1, 2, 3);
      }
    `,
  };
});
