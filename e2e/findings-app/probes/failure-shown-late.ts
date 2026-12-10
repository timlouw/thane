import { computed, defineComponent, html, when } from 'thane';
import { later } from '../shared/async-store.js';

type Product = { id: number; title: string };

// A failure whose message is in the branch that the end of loading puts on the page, the way a page that shows
// "loading" first and the rest after is written. When the run failed nothing read `error()` yet: the failure was
// thrown as an error nothing caught, although the page shows it a moment later.
export const FailureShownLate = defineComponent('failure-shown-late', () => {
  const products = computed(async (signal): Promise<Product[]> => {
    await later(0, signal);
    throw new Error('the list is down');
  });
  return html`
    ${when(
      products.loading(),
      html`<p class="fsl-loading">Loading…</p>`,
      html`
        <div>
          ${when(
            products.error(),
            html`<p class="fsl-failed">${String(products.error())}</p>`,
            html`<p class="fsl-count">${products()?.length ?? 0} products</p>`,
          )}
        </div>
      `,
    )}
  `;
});
