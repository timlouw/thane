import { defineComponent, signal, html, when, repeat } from 'thane';
import { expose } from '../shared/expose.js';
import { broken, fragile } from '../shared/tracking.js';

// Bindings that call a function of another module which throws as the component mounts: a text, the condition of
// a `when()` and a list's source. The component mounts all the same, each error is reported on its own, and each
// binding shows its value once the function returns one. The spec clears `broken` through `window.__probe`.
export const TrackedThrows = defineComponent('hardening-tracked-throws', () => {
  const rows = signal([{ id: 1 }, { id: 2 }]);
  expose('trackedThrows', { broken, rows });
  // prettier-ignore
  return html`<div>
    <p class="tt-text">${fragile('text', 'text')}</p>
    <div class="tt-when">${when(fragile('when', true), html`<b>shown</b>`)}</div>
    <ul class="tt-list">${repeat(fragile('list', rows()), (row) => html`<li>${row.id}</li>`, { key: 'id' })}</ul>
    <p class="tt-after">after</p>
  </div>`;
});
