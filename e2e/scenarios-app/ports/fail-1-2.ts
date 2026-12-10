// S-fail-1, rejected variant 2 (UNHANDLED_FAILURE): a place for one error class of three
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

export const Fail1V2 = defineComponent('rs-fail-1-2', () => {
  const failed = html`${when(name.error() instanceof BadId, html`<p>bad id</p>`)}`;
  return html`${when(name, (loaded) => html`<p>${loaded()}</p>`, { failed })}`;
});
