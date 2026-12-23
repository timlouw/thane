import { computed, defineComponent, html, repeat, signal, when } from 'thane';
import { expose } from '../shared/expose.js';

// The text a template writes, as a browser shows it: spaces beside a branch, character references, a value with
// `!important`, declarations a value gives, and a range beyond the browser's own limit of 100.
export const HardeningMarkupText = defineComponent(() => {
  const open = signal(true);
  const count = signal(1);
  const volume = signal(150);
  const limits = computed(() => ({ max: 200 }));
  const rows = signal([{ id: 1, at: 150, max: 200 }]);
  expose('markupText', { open, count, volume, rows });
  const extra = () => `height: ${count()}px`;
  // prettier-ignore
  return html`<div>
    <p class="mt-before">3 items${when(open(), html` (selected)`)}</p>
    <p class="mt-after">${when(open(), html`<b>Note:</b> `)}text</p>
    <p class="mt-words">one
      ${count()}
      <em>two</em> three</p>
    <a class="mt-reference" href="/s?a=1&amp;b=${count()}" title="&lt;${count()}&#62;">&lt;${count()}&gt;</a>
    <input class="mt-placeholder" placeholder="Enter a value here" value=${count()}>
    <p class="mt-important" style="color: ${count() > 1 ? 'red' : 'blue'} !important">x</p>
    <p class="mt-declarations" style="width: 10px; ${extra()}">x</p>
    <input class="mt-range" type="range" value=${volume()} max=${limits().max}>
    ${repeat(rows(), (row) => html`<input class="mt-row-range" type="range" value=${row.at} max=${row.max}>`, { key: 'id' })}
    <pre class="mt-pre">a
  ${when(open(), html`b
    c`)}</pre>
  </div>`;
});
