import { computed, defineComponent, signal, html, when, repeat, type Fragment } from 'thane';
import { countCall, expose } from '../shared/expose.js';
import { stock, low, stockLabel, tags } from '../shared/typed-store.js';

interface LabelProps {
  id: string;
  label: string;
  on: boolean;
  items: string[];
}

// No items, as one value: a new `[]` in a row child's props would be another value each time the row is updated
const none: string[] = [];

// A child that shows its props every way a template can: as text, an attribute and a class, through a helper
// and a computed, as a condition, and as the source of a list whose rows read a prop as well. It counts its
// mounts, so the spec can tell a child that was updated from one that was mounted again.
const HardeningLiveLabel = defineComponent<LabelProps>(({ props }) => {
  countCall('livePropsMount', props.id);
  const loud = () => props.label.toUpperCase();
  const length = computed(() => props.label.length);
  // prettier-ignore
  return html`<div class="lp" data-id=${props.id} title=${props.label} class:lp-on=${props.on}>
    <b class="lp-text">${props.label}</b> <i class="lp-loud">${loud()}</i> <u class="lp-length">${length()}</u>
    <s class="lp-when">${when(props.on, html`<em>on</em>`)}</s>
    <ul class="lp-items">${repeat(props.items, (item) => html`<li>${item}:${props.label}</li>`)}</ul>
  </div>`;
});

// A child that hands its props on to a child of its own
const HardeningLiveWrap = defineComponent<LabelProps>(
  ({ props }) =>
    html`<section class="lp-wrap"
      >${HardeningLiveLabel({ id: props.id, label: props.label + '!', on: props.on, items: props.items })}</section
    >`,
);

// A child with a prop beside a slot
const HardeningLiveCard = defineComponent<{ title: string; body: Fragment }>(
  ({ props }) => html`<article class="lp-card"><h4>${props.title}</h4>${props.body}</article>`,
);

// Props that read a signal, at every place a child is mounted: a signal of the component and one of a store, a
// function of another file (followed as it runs), a child that hands them on, a child in a branch, in a list
// row (beside a prop that reads the row's item) and as the row itself, a child beside a slot, and props that
// are spread. The spec writes the signals through `window.__probe`.
export const HardeningLiveProps = defineComponent(() => {
  const count = signal(1);
  const names = signal(['a']);
  const shown = signal(false);
  const todos = signal([
    { id: 1, title: 'one', done: signal(false) },
    { id: 2, title: 'two', done: signal(true) },
  ]);
  const options = signal<LabelProps>({ id: 'spread', label: 'first', on: false, items: none });
  // Another item under the first key
  const renew = (title: string) =>
    todos(todos().map((todo) => (todo.id === 1 ? { id: 1, title, done: signal(false) } : todo)));
  const subscribers = () => (count as unknown as { _s: unknown[] })._s.filter((s) => s != null).length;
  expose('liveProps', { count, names, shown, todos, options, stock, renew, subscribers });
  // prettier-ignore
  return html`<div>
    ${HardeningLiveLabel({ id: 'local', label: count() > 5 ? 'big' : 'small', on: count() > 2, items: names() })}
    ${HardeningLiveLabel({ id: 'store', label: `${stock()} in stock`, on: low(), items: tags })}
    ${HardeningLiveLabel({ id: 'tracked', label: stockLabel(), on: false, items: none })}
    ${HardeningLiveWrap({ id: 'wrap', label: 'n' + count(), on: count() > 2, items: names() })}
    <div class="lp-branch">${when(shown(), html`${HardeningLiveLabel({ id: 'branch', label: 'b' + count(), on: true, items: names() })}`)}</div>
    <ul class="lp-rows">${repeat(todos(), (todo, i) => html`<li>${HardeningLiveLabel({ id: 'row-' + todo.title, label: `${i} ${todo.done() ? 'done' : 'open'} ${count()}`, on: count() > 2, items: none })}</li>`, { key: 'id' })}</ul>
    <div class="lp-direct">${repeat(todos(), (todo) => HardeningLiveLabel({ id: 'direct-' + todo.id, label: todo.title + count(), on: todo.done(), items: none }), { key: 'id' })}</div>
    ${HardeningLiveCard({ title: 'card ' + count(), body: html`<em class="lp-slot">${count()}</em>` })}
    ${HardeningLiveLabel({ ...options() })}
  </div>`;
});
