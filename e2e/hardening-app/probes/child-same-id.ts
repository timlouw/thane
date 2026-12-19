import { defineComponent, signal, html, when } from 'thane';
import { expose } from '../shared/expose.js';
import { HardeningIdsChild } from '../shared/ids-child.js';

// A lookup inside a when() that shows later must not find a same-id element of a child
// component that sits before it (the id lookup searched the whole component root, children included).
export const HardeningChildSameId = defineComponent(() => {
  const t = signal('own');
  const show = signal(false);
  expose('childSameId', { t, show });
  return html`<div class="ids-nested">
    ${HardeningIdsChild()} ${when(show(), html`<div><p id="dev-shared" class="ids-own-p" title=${t()}>own</p></div>`)}
  </div>`;
});
