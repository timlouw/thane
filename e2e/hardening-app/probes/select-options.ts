import { defineComponent, html, repeat, signal, when } from 'thane';
import { expose } from '../shared/expose.js';

type Option = { id: string; name: string };

// Selects whose options a list makes, there from the start (`now`) and only later (`late`): on their own, with
// bind:value, in an option group, in a branch and in a list row. A radio group stands beside them, each radio
// checked by one signal that its own change writes.
export const HardeningSelectOptions = defineComponent(() => {
  const picked = signal('b');
  const now = signal<Option[]>([
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B' },
    { id: 'c', name: 'C' },
  ]);
  const late = signal<Option[]>([]);
  const rows = signal([
    { id: 1, pick: 'b' },
    { id: 2, pick: 'c' },
  ]);
  const show = signal(true);
  const size = signal('s');
  expose('selectOptions', { picked, now, late, rows, show, size });
  // prettier-ignore
  return html`<div>
    <select class="so" value=${picked()}>${repeat(now(), (o) => html`<option value=${o.id}>${o.name}</option>`, { key: 'id' })}</select>
    <select class="so" bind:value=${picked}>${repeat(late(), (o) => html`<option value=${o.id}>${o.name}</option>`, { key: 'id' })}</select>
    <select class="so" value=${`${picked()}`}><optgroup label="all">${repeat(late(), (o) => html`<option>${o.id}</option>`, { key: 'id' })}</optgroup></select>
    ${when(show(), html`<p><select class="so" bind:value=${picked}>${repeat(now(), (o) => html`<option value=${o.id}>${o.name}</option>`, { key: 'id' })}</select></p>`)}
    <ul>${repeat(rows(), (r) => html`<li><select class="so-row" value=${r.pick}>${repeat(now(), (o) => html`<option value=${o.id}>${o.name}</option>`, { key: 'id' })}</select></li>`, { key: 'id' })}</ul>
    <input class="so-size" type="radio" name="size" checked=${size() === 's'} @change=${size('s')} />
    <input class="so-size" type="radio" name="size" checked=${size() === 'l'} @change=${size('l')} />
  </div>`;
});
