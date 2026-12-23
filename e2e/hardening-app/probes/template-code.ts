import { defineComponent, html, repeat, signal, when } from 'thane';
import { expose } from '../shared/expose.js';

const cart = signal([2, 3]);
class Totals {
  get sum(): number {
    return cart().reduce((sum, price) => sum + price, 0);
  }
}
const totals = new Totals();

// What a template's code may hold beside values: comments, quotes and brackets in a regular expression,
// parentheses around a template, constants and helpers in a row's branch, getters, and a name used twice.
export const HardeningTemplateCode = defineComponent(() => {
  const open = signal(true);
  const count = signal(1);
  const items = signal(['x']);
  expose('templateCode', { open, count, items, cart });
  const label = 'fixed';
  const user = { name: 'Ann' };
  const twice = () => count() * 2;
  const view = {
    get next() {
      return count() + 1;
    },
  };
  const later = (by = count()) => by + 10;
  const header = html`<b>head</b>`;
  // prettier-ignore
  return html`<div>
    <p class="tc-comment">${when(open(), html`<!-- a "note" --> ${count()} items`)}</p>
    <button class="tc-handler" @click=${() => {
      // don't count twice: it's one (or "two")
      count(count() + 1);
    }}>${/* it's here */ count()}</button>
    <p class="tc-regex">${label.replace(/["'`{(]/g, '-')} ${'a"b'.replace(/"/g, '')}</p>
    <p class="tc-parens">${when(open(), (html`<i>${count()}</i>`))}${repeat(items(), (item) => (html`<u>${item}</u>`))}</p>
    <ul class="tc-row">${repeat(items(), (item) => html`<li title=${twice()} class:big=${twice() > 2}>${when(open(), html`<a title=${label}>${user.name} ${twice()} ${item}</a>`)}</li>`)}</ul>
    <p class="tc-getters" class:many=${totals.sum > 5}>${totals.sum} ${view.next} ${later()}</p>
    <ul class="tc-names">${header}${repeat(items(), (header) => html`<li>${header}</li>`)}</ul>
    <p class="tc-dropped"><!-- <b>${count()}</b> -->${count()}</p>
  </div>`;
});
