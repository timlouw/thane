import { computed, defineComponent, effect, html, repeat, signal, untrack, when } from 'thane';
import { expose } from '../shared/expose.js';

type Row = { id: number; label: string };

// A list from a computed that makes new objects, with a when() in each row, and an effect that writes what the
// computed reads when the loaded rows change. Each row's update wrote the row's signal, which ran the effect and
// then the list's update again, inside the update that was going on: a row fewer threw, and rows were left on the
// older items.
export const HardeningRowWhenComputed = defineComponent(() => {
  const loaded = signal<Row[]>([
    { id: 1, label: 'one' },
    { id: 2, label: 'two' },
    { id: 3, label: 'three' },
  ]);
  const round = signal(0);
  const marked = signal<number | null>(null);
  const rows = computed(() => loaded().map((row) => ({ ...row, label: `${row.label} ${round()}` })));
  effect(() => {
    loaded();
    untrack(() => round(round() + 1));
  });
  expose('rowWhenComputed', { loaded, marked });
  // prettier-ignore
  return html`<ul>
      ${repeat(
        rows(),
        (r) => html`<li class="when-computed-row">${r.label}${when(marked() === r.id, html`<b> marked</b>`)}</li>`, { key: "id" },
      )}
    </ul>`;
});
