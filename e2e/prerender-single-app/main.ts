/** An app without routes built with `--prerender`: one component, mounted into an element of the page. */
import { defineComponent, html, mount, signal } from 'thane';

const Counter = defineComponent('ps-counter', () => {
  const count = signal(0);
  const name = signal('');
  return html`
    <button class="ps-add" @click=${count(count() + 1)}>Count ${count()}</button>
    <input class="ps-name" name="name" bind:value=${name} />
    <output class="ps-name-out">${name()}</output>
  `;
});

mount(Counter, { target: document.getElementById('app')! });
