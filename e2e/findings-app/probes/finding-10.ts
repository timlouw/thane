import { computed, defineComponent, html, when } from 'thane';
import { later } from '../shared/async-store.js';

// Finding 10: a load that fails. Written as an async computed that `when()` shows, the failure has a branch of
// its own: the page says that it failed, and no error is left uncaught.
export const Finding10 = defineComponent('finding-10', () => {
  const status = computed(async (signal) => {
    await later('answered', signal);
    throw new Error('boom');
  });
  return html`
    ${when(status, html`<p class="f10-status">ready</p>`, {
      loading: html`<p class="f10-status">loading</p>`,
      failed: html`<p class="f10-status">failed</p> <p class="f10-error">${String(status.error())}</p>`,
    })}
  `;
});
