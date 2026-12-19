import { defineComponent, signal, html, repeat } from 'thane';
import { expose } from '../shared/expose.js';

// Two-way bindings (an input, a checkbox, a select, a row's input), a handler beside one, and class toggles
export const BindAndClass = defineComponent('hardening-bind-and-class', () => {
  const name = signal('ada');
  const agree = signal(false);
  const size = signal('m');
  // What a handler beside a binding read from the signal when it ran: the binding has written it by then
  const seen = signal('');
  const rows = signal([
    { id: 1, label: signal('one') },
    { id: 2, label: signal('two') },
  ]);
  expose('bindAndClass', { name, agree, size });
  return html`<form>
    <input
      class="bc-name field"
      @input=${seen('typed ' + name())}
      bind:value=${name}
      class:empty=${name() === ''}
      class:long=${name().length > 5}
    />
    <input class="bc-agree" type="checkbox" bind:checked=${agree} @change=${seen('ticked ' + agree())} />
    <select class="bc-size" bind:value=${size}>
      <option value="s">S</option>
      <option value="m">M</option>
      <option value="l">L</option>
    </select>
    <p class="bc-out">${name()} ${agree() ? 'agreed' : 'not yet'} ${size()}</p>
    <p class="bc-seen">${seen()}</p>
    <ul>
      ${repeat(
        rows(),
        (row) => html`
          <li>
            <input class="bc-row" bind:value=${row.label} @input=${seen('row ' + row.label())} />
            <b class="bc-row-out">${row.label()}</b>
          </li>
        `,
        { key: 'id' },
      )}
    </ul>
  </form>`;
});
