import { defineComponent, signal, html, repeat } from 'thane';
import { expose } from '../shared/expose.js';

// Events in list rows run as listeners on their own elements would: a key modifier is checked before .prevent,
// two keys on one element each run their handler, handlers of nested elements run from the inside out (a
// handler that returns early does not keep the outer ones from running), .stop keeps the outer ones and the
// list's own from running, a handler inside an element whose handler has .stop still runs, and an event that
// does not bubble reaches its handler.
export const RowEvents = defineComponent('hardening-row-events', () => {
  const log = signal<string[]>([]);
  const add = (entry: string) => log([...log(), entry]);
  const rows = signal([{ id: 1 }, { id: 2 }]);
  expose('rowEvents', { log, rows });
  return html`<div>
    <ul class="re-keys">
      ${repeat(
        rows(),
        (r) =>
          html`<li>
            <input @keydown.enter.prevent=${() => add('enter ' + r.id)} @keydown.esc=${() => add('esc ' + r.id)} />
          </li>`,
        { key: 'id' },
      )}
    </ul>
    <ul class="re-root-key">
      ${repeat(
        rows(),
        (r) =>
          html`<li @keydown.enter=${() => add('root enter ' + r.id)}>
            <input @keydown.esc=${() => add('inner esc ' + r.id)} />
          </li>`,
        { key: 'id' },
      )}
    </ul>
    <ul class="re-nested" @click=${() => add('list')}>
      ${repeat(
        rows(),
        (r) =>
          html`<li @click=${() => add('root ' + r.id)}>
            <div @click=${() => add('outer ' + r.id)}>
              <button class="re-inner" @click=${() => add('inner ' + r.id)}>inner</button>
            </div>
            <button class="re-stop" @click.stop=${() => add('stop ' + r.id)}>stop</button>
          </li>`,
        { key: 'id' },
      )}
    </ul>
    <ul class="re-own-outer">
      ${repeat(
        rows(),
        (r) =>
          html`<li>
            <div @click.stop=${() => add('outer stop ' + r.id)}>
              <button @click=${() => add('inner plain ' + r.id)}>inner</button>
            </div>
          </li>`,
        { key: 'id' },
      )}
    </ul>
    <ul class="re-return">
      ${repeat(
        rows(),
        (r) =>
          html`<li @click=${() => add('row ' + r.id)}>
            <button
              @click=${() => {
                if (r.id === 1) return;
                add('button ' + r.id);
              }}
            >
              go
            </button>
          </li>`,
        { key: 'id' },
      )}
    </ul>
    <ul class="re-no-bubble">
      ${repeat(
        rows(),
        (r) =>
          html`<li>
            <input @focus=${() => add('focus ' + r.id)} @blur=${() => add('blur ' + r.id)} />
            <span @mouseenter=${() => add('mouseenter ' + r.id)}>hover</span>
          </li>`,
        { key: 'id' },
      )}
    </ul>
  </div>`;
});
