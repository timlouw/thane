// S-guess-equation, rejected variant 4 (GUESS_WHILE_LOADING): an optimistic value made while its value loads again
import { action, computed, defineComponent, html, signal, when } from 'thane';
import { ask } from './prelude.js';

export const GuessEquationV4 = defineComponent('rs-guess-equation-4', () => {
  const id = signal(1);
  const likes = computed(async (signal) => ask<number>(`likes:${id()}`, signal).catch(() => 0));
  const send = action(async () => {
    likes.optimistic((likes() ?? 0) + 1);
    await ask(`like:${id()}`).catch(() => null);
  });
  return html`
    <button class="next" @click=${id(id() + 1)}>next</button>
    <button class="send" @click=${send()}>${likes()}</button>
    ${when(likes.error() || send.error(), html`<p>failed</p>`)}
  `;
});
