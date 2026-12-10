// S-fail-2, rejected variant 3 (UNHANDLED_FAILURE): a child that shows one error class of the value it is given
import { computed, defineComponent, html, signal, when, type AsyncComputed } from 'thane';
import { ask } from './prelude.js';

class Missing extends Error {}

const key = signal('a');
const value = computed(async (signal) => {
  if (key() === '') throw new Missing(`missing ${key()}`);
  return ask(`v:${key()}`, signal);
});

const Line = defineComponent<{ text: AsyncComputed<string> }>('rs-fail-2-3-line', ({ props }) => {
  const failed = html`${when(props.text.error() instanceof Missing, html`<p>-</p>`)}`;
  return html`${when(props.text, (loaded) => html`<p>${loaded()}</p>`, { failed })}`;
});

export const Fail2V3 = defineComponent('rs-fail-2-3', () => html`${Line({ text: value })}`);
