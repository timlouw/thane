import { defineComponent, signal, html, repeat } from 'thane';
import { expose } from '../shared/expose.js';

// Reference: a keyed list is patched in place. Replacing one item changes that row's text and nothing else.
export const KeyedList = defineComponent('findings-keyed-list', () => {
  const items = signal([
    { id: 1, label: 'one' },
    { id: 2, label: 'two' },
    { id: 3, label: 'three' },
  ]);
  expose('keyedList', { items });
  return html`<ul class="kl-list">
    ${repeat(items(), (item) => html`<li class="kl-row">${item.label}</li>`, { key: 'id' })}
  </ul>`;
});
