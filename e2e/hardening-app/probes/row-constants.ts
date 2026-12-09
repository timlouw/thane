import { defineComponent, signal, html, repeat } from 'thane';
import { expose } from '../shared/expose.js';

const PREFIX = 'no.';
const shout = (text: string): string => text.toUpperCase() + '!';

// Values in a row that read neither the row's item nor a signal: a constant of the file and one of the
// setup, as text beside other text and as an element's whole content, in an attribute alone and beside static
// text, a property (disabled), and a call of a plain function. The second list's rows hold nothing else, and the
// third list's row function takes no parameter at all.
export const RowConstants = defineComponent('hardening-row-constants', () => {
  const items = signal([
    { id: 1, name: 'a' },
    { id: 2, name: 'b' },
  ]);
  const label = 'Edit';
  const tone = 'calm';
  const off = true;
  expose('rowConstants', { items });
  // prettier-ignore
  return html`<div>
    <ul class="rk-mixed">${repeat(items(), (item) => html`<li class="rk-row ${tone}" title=${label}>${PREFIX} ${item.id} <b>${label}</b> <i>${shout('go')}</i><button disabled=${off}>${item.name}</button></li>`, { key: 'id' })}</ul>
    <ul class="rk-only">${repeat(items(), (_item) => html`<li title=${label}>${PREFIX} <b>${shout(label)}</b></li>`)}</ul>
    <ul class="rk-none">${repeat(items(), () => html`<li title=${label}>${PREFIX} <b>${shout(label)}</b></li>`)}</ul>
  </div>`;
});
