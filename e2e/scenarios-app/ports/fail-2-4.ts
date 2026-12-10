// S-fail-2, rejected variant 4 (UNCAUGHT_ACTION_FAILURE): a child's handler reads a prop that a loaded value fills
import { computed, defineComponent, html, signal, when } from 'thane';
import { ask, log } from './prelude.js';

const Btn = defineComponent<{ v: string }>('rs-fail-2-4-btn', ({ props }) => {
  const go = () => log(props.v);
  return html`<button @click=${go}>go</button>`;
});

export const Fail2V4 = defineComponent('rs-fail-2-4', () => {
  const key = signal('a');
  const value = computed(async (signal) => ask(`v:${key()}`, signal));
  return html`
    <i @click=${key('b')}>next</i>
    ${when(value, (loaded) => html`${Btn({ v: loaded() })}`, { failed: html`<p>${String(value.error())}</p>` })}
  `;
});
