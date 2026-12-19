import { css, defineComponent, html, ref, signal } from 'thane';

/** How often the shell was set up in this page: once, whatever the page came with */
const setups = signal(0);

export const Shell = defineComponent('pr-shell', () => {
  const query = signal('');
  // What a visitor left here before: the build's browser has none, so the page is written with an empty field
  const draft = signal(localStorage.getItem('pr-draft') ?? '');
  // The visits this browser has made: the build opens every page as a first visit
  const visits = Number(localStorage.getItem('pr-visits') ?? 0) + 1;
  localStorage.setItem('pr-visits', String(visits));
  const clicks = signal(0);
  const nav = ref<HTMLElement>();
  const inDocument = signal('');
  setups(setups() + 1);
  return {
    template: html`
      <nav class="pr-nav" ${nav}>
        <a class="pr-to-home" href="/">Home</a>
        <a class="pr-to-about" href="/about">About</a>
        <a class="pr-to-user" href="/users/7">User 7</a>
        <input class="pr-query" name="query" bind:value=${query} />
        <output class="pr-query-out">${query()}</output>
        <output class="pr-setups">${setups()}</output>
        <input class="pr-draft" name="draft" bind:value=${draft} />
        <output class="pr-draft-out">${draft()}</output>
        <button class="pr-shell-count" @click=${clicks(clicks() + 1)}>Shell ${clicks()}</button>
        <output class="pr-shell-mounted">${inDocument()}</output>
        <output class="pr-visits">${visits}</output>
      </nav>
      <router-outlet></router-outlet>
    `,
    styles: css`
      .pr-nav {
        color: rgb(1, 2, 3);
      }
    `,
    // The shell is in the document when it mounts, whatever the page came with
    onMount: () => inDocument(String(nav.el.isConnected)),
  };
});
