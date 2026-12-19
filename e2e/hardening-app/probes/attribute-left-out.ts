import { defineComponent, html, repeat, signal } from 'thane';
import { expose } from '../shared/expose.js';

type Row = { id: number; note: string | null; look?: string };

// A binding that gives null or undefined leaves its attribute out, and writes it again when it gives a value: a
// signal alone, an expression, one whose first value is undefined, a row's attribute from its item, and a row's
// attribute that follows a signal of the component (the selected row). true and false are written as those words.
// `class` and `value` are written as properties: null and undefined are no class and an empty field, not the word.
// The spec drives the signals through `window.__probe`.
export const AttributeLeftOut = defineComponent('hardening-attribute-left-out', () => {
  const note = signal<string | null>(null);
  const first = signal<string | undefined>(undefined);
  const on = signal(false);
  const pressed = signal(false);
  const selected = signal(2);
  const look = signal<string | undefined>(undefined);
  const field = signal<string | null | undefined>(undefined);
  const rows = signal<Row[]>([
    { id: 1, note: 'one', look: 'first' },
    { id: 2, note: null },
    { id: 3, note: 'three' },
  ]);
  expose('attributeLeftOut', { note, first, on, pressed, selected, look, field, rows });
  // prettier-ignore
  return html`<div>
    <p class="alo-signal" title=${note()}>signal</p>
    <p class="alo-expr" title=${note() ?? undefined}>expression</p>
    <p class="alo-first" data-first=${first()}>first</p>
    <p class="alo-cond" aria-current=${on() ? 'page' : undefined}>condition</p>
    <button class="alo-pressed" aria-pressed=${pressed()}>pressed</button>
    <p data-testid="alo-look" class=${look()}>class</p>
    <p data-testid="alo-look-expr" class=${on() ? look() : undefined}>class</p>
    <input class="alo-field" value=${field()} />
    <ul>${repeat(rows(), (row) => html`<li data-testid="alo-row" class=${row.look} title=${row.note} aria-current=${row.id === selected() ? 'true' : undefined}>${row.id}</li>`, { key: 'id' })}</ul>
  </div>`;
});
