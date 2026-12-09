import { defineComponent, signal, html, when, repeat } from 'thane';
import { expose } from '../shared/expose.js';
import { unit, limit, withUnit, overLimit, firstFew, tools } from '../shared/tracking.js';

const TrackedKid = defineComponent<{ n: number }>('hardening-tracked-kid', ({ props }) => {
  return html`<span class="tb-kid">${withUnit(props.n)}</span>`;
});

// Bindings that call a function of another module with arguments. The function reads a signal of its own module
// (`unit`, `limit`), which the binding's expression does not name: a text, an attribute, a class, a member of an
// imported object, a helper of the component that calls one, a value with no signal in sight, a `when()` with one
// and with two templates, a list's source, and a row's text, attribute, index and `when()`. The last block is a
// child in a `when()`, which is destroyed when the block hides. The spec drives the signals through
// `window.__probe`.
export const TrackedBindings = defineComponent('hardening-tracked-bindings', () => {
  const size = signal(1);
  const kid = signal(true);
  const rows = signal([
    { id: 1, n: 1 },
    { id: 2, n: 2 },
    { id: 3, n: 3 },
  ]);
  const doubled = (n: number) => withUnit(n * 2);
  expose('trackedBindings', { size, kid, rows, unit, limit });
  // prettier-ignore
  return html`<div>
    <p class="tb-text" title=${withUnit(size())} class:tb-over=${overLimit(size())}>${withUnit(size())} ${tools.label('t')} ${doubled(size())}</p>
    <p class="tb-static">${withUnit(7)}</p>
    <div class="tb-when">${when(overLimit(size()), html`<b>${withUnit(size())}</b>`)}</div>
    <div class="tb-else">${when(overLimit(size()), html`<b>over</b>`, html`<i>${withUnit(0)}</i>`)}</div>
    <ul class="tb-list">${repeat(firstFew(rows()), (row) => html`<li>${row.id}: ${withUnit(row.n)}</li>`, { key: 'id' })}</ul>
    <ul class="tb-rows">${repeat(rows(), (row, i) => html`<li title=${withUnit(row.n)}><b>${withUnit(i)}</b> ${when(overLimit(row.n), html`<em>${withUnit(row.n)}</em>`)}</li>`, { key: 'id' })}</ul>
    <div class="tb-kid-host">${when(kid(), html`${TrackedKid({ n: 4 })}`)}</div>
  </div>`;
});
