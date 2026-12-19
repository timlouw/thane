import { defineComponent, html } from 'thane';
import { count } from '../shared/store.js';

const Finding2StoreLabel = defineComponent<{ label: string }>(({ props }) => ({
  template: html`<span class="f2-store">${props.label}</span>`,
}));

// Finding 2, with a signal imported from a store: the same single evaluation, and no warning from the build.
export const Finding2Store = defineComponent(() => {
  return html`<div>${Finding2StoreLabel({ label: count() > 5 ? 'big' : 'small' })}</div>`;
});
