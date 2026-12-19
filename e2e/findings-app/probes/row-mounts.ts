import { defineComponent, html, ref, repeat, signal } from 'thane';
import { expose } from '../shared/expose.js';

const log: string[] = [];

// A component in a list's row measures and focuses its field in onMount: the row is in the document by then,
// also when the list was empty before and creates all its rows at once.
const FindingsRowCell = defineComponent<{ name: string }>(({ props }) => {
  const field = ref<HTMLInputElement>();
  return {
    template: html`<input class="rm-field" ${field} />`,
    onMount: () => {
      field.el.focus();
      const shown = field.el.isConnected && field.el.getBoundingClientRect().width > 0;
      log.push(`${props.name} ${shown ? 'in' : 'out'}${document.activeElement === field.el ? ' focused' : ''}`);
    },
  };
});

type Group = { id: number; cells: number[] };

export const FindingsRowMounts = defineComponent(() => {
  const start = signal([{ id: 1 }, { id: 2 }]);
  const later = signal<{ id: number }[]>([]);
  const groups = signal<Group[]>([]);
  expose('rowMounts', { later, groups, log });
  return {
    template: html`
      <ul class="rm-start">
        ${repeat(start(), (row) => html`<li>${FindingsRowCell({ name: `start-${row.id}` })}</li>`, { key: 'id' })}
      </ul>
      <ul class="rm-later">
        ${repeat(later(), (row) => html`<li>${FindingsRowCell({ name: `later-${row.id}` })}</li>`, { key: 'id' })}
      </ul>
      <ul class="rm-groups">
        ${repeat(
          groups(),
          (group) => html`
            <li>
              <ol>
                ${repeat(group.cells, (cell) => html`<li>${FindingsRowCell({ name: `cell-${cell}` })}</li>`, {
                  key: (cell) => cell,
                })}
              </ol>
            </li>
          `,
          { key: 'id' },
        )}
      </ul>
    `,
    onMount: () => log.push('list mounted'),
  };
});
