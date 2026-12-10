// S-fail-1, rejected variant 1 (UNHANDLED_FAILURE): a place for each of two error classes, and none for a third
import { computed, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

class BadId extends Error {}
class NotFound extends Error {}

const id = signal(1);
const user = computed(async (signal) => {
  if (id() <= 0) throw new BadId(`bad id ${id()}`);
  return ask<{ name: string } | null>(`u:${id()}`, signal);
});
const name = computed(async () => {
  const found = await user.load();
  if (found === null) throw new NotFound(`no user ${id()}`);
  return found.name;
});

export const Fail1V1 = defineComponent('rs-fail-1-1', () => {
  const failed = html`
    ${when(name.error() instanceof BadId, html`<p>bad id</p>`)}
    ${when(name.error() instanceof NotFound, html`<p>(nobody)</p>`)}
  `;
  return html`<p>#${id()}</p>${when(name, (loaded) => html`<p>${loaded()}</p>`, { failed })}`;
});
