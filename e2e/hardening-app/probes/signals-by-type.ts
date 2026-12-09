import { defineComponent, signal, html, when, repeat, untrack, type ReadonlySignal } from 'thane';
import { expose } from '../shared/expose.js';
import { stock, low, stockLabel, cart, tags } from '../shared/typed-store.js';
import * as store from '../shared/typed-store.js';

// A child that calls two props without arguments: a function, and a signal
const TypedBadge = defineComponent<{ label: () => string; count: ReadonlySignal<number> }>(
  'hardening-typed-badge',
  ({ props }) => html`<b class="st-badge">${props.label()} ${props.count()}</b>`,
);

// Calls of what the file does not declare as a signal or a function, which the build compiles by their types:
// an imported signal, computed and plain function; the same through a namespace import and as members of an
// imported object; a signal and a function that an object of the setup holds; a function of the language; a
// helper over an imported signal, and one that is handed a signal; a signal held by each item of a list; a
// signal held by a value that a `when()` branch is given; and a child's function prop. The spec writes the
// signals through `window.__probe`.
export const SignalsByType = defineComponent('hardening-signals-by-type', () => {
  const form = { name: signal('ada'), shout: (): string => form.name().toUpperCase() };
  const todos = signal([
    { id: 1, title: ' a ', done: signal(false) },
    { id: 2, title: ' b ', done: signal(true) },
  ]);
  // A value the setup may not have: the branch that is given it reads the signal it holds. Whether there is
  // one is read once on purpose, which `untrack()` says.
  const owner = untrack(() => todos().length > 0) ? { nick: signal('ann') } : undefined;
  const total = () => stock() * 10;
  const twice = (given: () => number) => given() * 2;
  // Another first item under the same key, with a signal of its own
  const renew = (title: string) => todos([{ id: 1, title, done: signal(false) }, ...todos().slice(1)]);
  expose('signalsByType', { stock, count: cart.count, name: form.name, nick: owner?.nick, todos, renew });
  // prettier-ignore
  return html`<div>
    <p class="st-names" title=${stockLabel()}>${stock()} ${low()} ${stockLabel()} ${total()} ${twice(stock)}</p>
    <p class="st-members" class:st-low=${store.low()}>${store.stock()} ${cart.count()} ${cart.total()} ${cart.describe()} ${tags.join()}</p>
    <p class="st-form">${form.name()} ${form.shout()}</p>
    <div class="st-when">${when(store.low(), html`<b>low</b>`)}${when(stockLabel() === '0 left', html`<i>none</i>`)}</div>
    <ul class="st-rows">${repeat(todos(), (todo) => html`<li class:st-done=${todo.done()}>${todo.title.trim()} ${todo.done() ? 'done' : 'open'}</li>`, { key: 'id' })}</ul>
    <div class="st-owner">${when(owner, (one) => html`<i>${one.nick()}</i>`)}</div>
    ${TypedBadge({ label: stockLabel, count: cart.count })}
  </div>`;
});
