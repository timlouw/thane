// prettier-ignore
import { defineComponent, html, signal, type Fragment } from 'thane';
import { expose } from '../shared/expose.js';

const count = signal(1);

const Shorthand = defineComponent(() => {
  const template = html`<i>${count()}</i>`;
  return { template };
});
// prettier-ignore
const Parenthesised = defineComponent(() => {
  return ({ template: (html`<i>${count()}</i>`) });
});
const Checked = defineComponent(() => ({ template: html`<i>${count()}</i>` }) satisfies { template: Fragment });

// Every way a setup may write what it returns.
export const HardeningReturnedShapes = defineComponent(() => {
  expose('returnedShapes', { count });
  return html`<div class="returned">${Shorthand()}${Parenthesised()}${Checked()}</div>`;
});
