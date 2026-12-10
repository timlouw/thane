import { computed, defineComponent, html, signal, when } from 'thane';

// Two computeds that change while nothing on the page reads them, are then shown by a branch that opens, and go
// back to their first values. A computed measured a change against the value its last followers were given, which
// was its first: it found none, told no one, and the branch kept what it had opened with.
export const ComputedShownLate = defineComponent('hardening-computed-shown-late', () => {
  const open = signal(false);
  const busy = signal(false);
  const state = computed(() => (busy() ? 'busy' : 'idle'));
  const waiting = computed(() => open() && busy());
  const start = () => {
    busy(true);
    open(true);
  };
  return html`
    <button class="csl-start" @click=${start}>start</button>
    <button class="csl-done" @click=${busy(false)}>done</button>
    ${when(
      open(),
      html`
        <div>
          <p class="csl-text">${state()}</p>
          ${when(waiting(), html`<p class="csl-when">waiting</p>`, html`<p class="csl-when">ready</p>`)}
        </div>
      `,
    )}
  `;
});
