import { defineComponent, html, signal, when, type ReadonlySignal } from 'thane';

// A prop that may not be passed, shown as THANE018's fix says: inside `when(props.x, (s) => html\`…\`)`. The prop
// is a plain function in one component and a signal in the other, and each is read as what its type says.
const Named = defineComponent<{ label?: () => string }>(
  ({ props }) => html`<p class="ofp-fn">${when(props.label, (s) => html`<b>${s()}</b>`, html`<i>none</i>`)}</p>`,
);
const Counted = defineComponent<{ count?: ReadonlySignal<number> }>(
  ({ props }) => html`<p class="ofp-sig">${when(props.count, (s) => html`<b>${s()}</b>`, html`<i>none</i>`)}</p>`,
);

export const OptionalFunctionProp = defineComponent('findings-optional-function-prop', () => {
  const clicks = signal(0);
  return html`
    <button class="ofp-add" @click=${clicks(clicks() + 1)}>Add</button>
    ${Named({ label: () => `clicks ${clicks()}` })} ${Named({})} ${Counted({ count: clicks })} ${Counted({})}
  `;
});
