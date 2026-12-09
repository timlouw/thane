import { defineComponent, html } from 'thane';
import { count } from '../shared/store.js';

const Label = defineComponent<{ label: string }>('finding-2-store-label', ({ props }) => ({
  template: html`<span class="f2-store">${props.label}</span>`,
}));

// Finding 2, with a signal imported from a store: the same single evaluation, and no warning from the build.
export const Finding2Store = defineComponent('finding-2-store', () => {
  return html`<div>${Label({ label: count() > 5 ? 'big' : 'small' })}</div>`;
});
