import { defineComponent, signal, type Signal, html, repeat, when } from 'thane';
import { expose } from '../shared/expose.js';
import { HardeningProbeCard } from '../shared/probe-card.js';

type Item = { id: number; on: boolean; name: string; tags: string[] };

const item = (id: number): Signal<Item> => signal({ id, on: false, name: `n${id}`, tags: [`t${id}`] });

// Rows whose items are signals (the Signal<Signal<T>[]> pattern), bound in the row itself: a class, an
// attribute, a text that is its element's whole content, a text beside other text and one beside another
// signal all call the item. The first list is keyed by the item's id. The second has no key, so a row is
// given the signal now at its position when the list changes. The third and fourth give the item's name to a
// child component: one in the row's markup, one that is the row. The fifth has what a row nests, each part calling
// the item: a `when()` with both branches, whose first one writes the item from a handler, an inner list over the
// item's tags, and a child component in a branch. It has no key either. The last one's items are plain functions,
// which have nothing to follow. The spec drives the lists and their items through `window.__probe`.
export const HardeningSignalItemBindings = defineComponent(() => {
  const keyed = signal([item(1), item(2), item(3)]);
  const placed = signal([item(1), item(2), item(3)]);
  const cards = signal([item(1), item(2)]);
  const nested = signal([item(1), item(2), item(3)]);
  const suffix = signal('!');
  const getters = [() => 'f1', () => 'f2'];
  expose('signalItemBindings', { keyed, placed, cards, nested, suffix, item });
  // prettier-ignore
  return html`<div>
    <ul class="sig-keyed">${repeat(keyed(), (row) => html`<li class=${row().on ? 'sig-row on' : 'sig-row'} title=${row().name}><b>${row().name}</b> <i>#${row().id} ${row().name}${suffix()}</i></li>`, { key: (row) => row().id })}</ul>
    <ul class="sig-placed">${repeat(placed(), (row, i) => html`<li class="sig-at" data-on=${row().on ? 'yes' : 'no'}>${i}: ${row().name}</li>`)}</ul>
    <ul class="sig-cards">${repeat(cards(), (row) => html`<li class="sig-card">${HardeningProbeCard({ label: row().name })}</li>`, { key: (row) => row().id })}</ul>
    <div class="sig-card-rows">${repeat(cards(), (row) => HardeningProbeCard({ label: 'row ' + row().name }), { key: (row) => row().id })}</div>
    <ul class="sig-nested">${repeat(nested(), (row) => html`<li class="sig-nest"><span class="sig-nest-state">${when(row().on, html`<b>${row().name}</b><button class="sig-nest-flip" @click=${() => row({ ...row(), on: false })}></button>`, html`<i>off ${row().name}</i>`)}</span><span class="sig-nest-tags">${repeat(row().tags, (tag) => html`<em>${row().name}/${tag}</em>`)}</span><span class="sig-nest-card">${when(row().on, html`${HardeningProbeCard({ label: 'in ' + row().name })}`)}</span></li>`)}</ul>
    <ul class="sig-fns">${repeat(getters, (get) => html`<li class="sig-fn">${get()}</li>`)}</ul>
  </div>`;
});
