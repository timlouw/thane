import { defineComponent, signal, html } from 'thane';
import { expose } from '../shared/expose.js';

const Finding2LocalLabel = defineComponent<{ label: string }>(({ props }) => ({
  template: html`<span class="f2-local">${props.label}</span>`,
}));

// Finding 2, with a signal this file declares: the prop expression is evaluated once, at the child call.
export const Finding2Local = defineComponent(() => {
  const count = signal(0);
  expose('finding2Local', { count });
  return html`<div>${Finding2LocalLabel({ label: count() > 5 ? 'big' : 'small' })}</div>`;
});
