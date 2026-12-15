import { computed, defineComponent, html, repeat, signal } from 'thane';
import { expose } from '../shared/expose.js';

// Finding 11: a list whose source is a function of the component. The list follows the signals the function
// reads: two signals in the first, and in the second the state of an async computed, as an app writes it that
// shows no rows while its list loads.
export const Finding11 = defineComponent('finding-11', () => {
  const all = signal([1, 2, 3]);
  const max = signal(2);
  const rows = () => all().filter((n) => n <= max());

  let land: (loaded: number[]) => void = () => {};
  const loaded = computed(async () => new Promise<number[]>((resolve) => (land = resolve)));
  const shown = () => (loaded.loading() || loaded.error() ? [] : (loaded() ?? []));

  expose('finding11', { all, max, land: (rows: number[]) => land(rows) });
  return html`
    <ul class="f11-rows">
      ${repeat(rows(), (n) => html`<li>${n}</li>`, { key: (n) => n })}
    </ul>
    <p class="f11-count">${rows().length}</p>
    <ul class="f11-loaded">
      ${repeat(shown(), (n) => html`<li>${n}</li>`, { key: (n) => n })}
    </ul>
  `;
});
