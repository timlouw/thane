import { defineComponent, effect, html, signal, type Signal } from 'thane';

// A binding does not write a first value that the template holds, when nothing can have written the signal
// before the bindings start. `held` is such a signal. Each of the others is written before the bindings start
// (by the setup, an effect, a function the setup calls) or as they do (by a child's setup, by onMount), and the
// page shows what was written.
const Writer = defineComponent<{ into: Signal<string> }>(({ props }) => {
  props.into('child');
  return html`<i class="hf-writer">writer</i>`;
});

export const HeldFirstValues = defineComponent('hardening-held-first-values', () => {
  const held = signal('first');
  const early = signal('first');
  early('setup');
  const fromEffect = signal('first');
  // Written only once `early` has changed: an effect that copied it whole would be a `linked` signal (THANE417)
  effect(() => {
    if (early() !== 'first') fromEffect(`effect after ${early()}`);
  });
  const fromCall = signal('first');
  const write = () => fromCall(fromCall() === 'first' ? 'call' : 'click');
  write();
  const fromMount = signal('first');
  const fromChild = signal('first');
  const change = () => {
    held('next');
    fromMount('click');
  };
  return {
    template: html`
      <div>
        <p class="hf-held" title=${held()}>${held()}</p>
        <p class="hf-early" title=${early()}>${early()}</p>
        <p class="hf-effect">${fromEffect()}</p>
        <p class="hf-call">${fromCall()}</p>
        <p class="hf-mount" title=${fromMount()}>${fromMount()}</p>
        <p class="hf-child">${fromChild()}</p>
        ${Writer({ into: fromChild })}
        <button class="hf-change" @click=${change}>change</button>
        <button class="hf-write" @click=${write}>write</button>
      </div>
    `,
    onMount: () => {
      fromMount('mount');
    },
  };
});
