/**
 * An app without routes built with `--prerender`: one component, mounted into an element of the page. The
 * component has styles and keyframes, and the same file mounts it.
 */
import { css, defineComponent, html, mount, signal } from 'thane';

const Counter = defineComponent('ps-counter', () => {
  const count = signal(0);
  const name = signal('');
  return {
    template: html`
      <button class="ps-add" @click=${count(count() + 1)}>Count ${count()}</button>
      <input class="ps-name" name="name" bind:value=${name} />
      <output class="ps-name-out">${name()}</output>
    `,
    styles: css`
      .ps-add {
        color: rgb(16, 17, 18);
        animation: ps-pulse 2s infinite;
      }
      @keyframes ps-pulse {
        to {
          opacity: 0.9;
        }
      }
    `,
  };
});

mount(Counter, { target: document.getElementById('app')! });
