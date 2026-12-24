import { defineComponent, html, repeat, signal } from 'thane';
import { countCall, expose } from '../shared/expose.js';

// Lists that are the whole content of an element that has a state of its own: the focus, an open popover, a class
// that is told when it leaves the page. Filling an empty list leaves the state as it was.
customElements.define(
  'rows-tray',
  class extends HTMLElement {
    connectedCallback(): void {
      countCall('tray', 'connected');
    }
    disconnectedCallback(): void {
      countCall('tray', 'disconnected');
    }
  },
);

export const FindingsListFillsInPlace = defineComponent(() => {
  const rows = signal<number[]>([]);
  expose('listFillsInPlace', { rows });
  return html`
    <ul class="focus-rows" tabindex="0">
      ${repeat(rows(), (n) => html`<li>${n}</li>`, { key: (n) => n })}
    </ul>
    <div class="popover-rows" popover="manual">${repeat(rows(), (n) => html`<p>${n}</p>`, { key: (n) => n })}</div>
    <rows-tray class="tray-rows">${repeat(rows(), (n) => html`<p>${n}</p>`, { key: (n) => n })}</rows-tray>
  `;
});
