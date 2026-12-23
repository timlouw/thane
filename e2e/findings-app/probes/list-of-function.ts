import { computed, defineComponent, html, repeat, signal } from 'thane';
import { expose } from '../shared/expose.js';

// A list whose source is a function of the component. The list follows the signals the function
// reads: two signals in the first, and in the second the state of an async computed, as an app writes it that
// shows no rows while its list loads.
export const FindingsListOfFunction = defineComponent(() => {
  const all = signal([1, 2, 3]);
  const max = signal(2);
  const rows = () => all().filter((n) => n <= max());

  let land: (loaded: number[]) => void = () => {};
  const loaded = computed(async () => new Promise<number[]>((resolve) => (land = resolve)));
  const shown = () => (loaded.loading() || loaded.error() ? [] : (loaded() ?? []));

  expose('listOfFunction', { all, max, land: (rows: number[]) => land(rows) });
  return html`
    <ul class="fn-rows">
      ${repeat(rows(), (n) => html`<li>${n}</li>`, { key: (n) => n })}
    </ul>
    <p class="fn-count">${rows().length}</p>
    <ul class="fn-loaded">
      ${repeat(shown(), (n) => html`<li>${n}</li>`, { key: (n) => n })}
    </ul>
  `;
});
