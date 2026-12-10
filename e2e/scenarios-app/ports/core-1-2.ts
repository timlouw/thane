// S-core-1, rejected variant 2 (W-2): a write as a statement of the component's body
import { defineComponent, html, signal } from 'thane';

export const Core1V2 = defineComponent('rs-core-1-2', () => {
  const count = signal(0);
  count(1);
  return html`<p>${count()}</p>`;
});
