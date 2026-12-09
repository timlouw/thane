import { computed, defineComponent, effect, html, when } from 'thane';
import { navigate, setMeta } from 'thane/router';

type Product = { name: string; summary: string; photo: string };

/** Stands for a request: the product, a moment later, unless the run was aborted meanwhile */
const loadProduct = (id: string, signal: AbortSignal): Promise<Product> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => resolve({ name: `Widget ${id}`, summary: 'A fine widget', photo: '/img/widget.png' }),
      50,
    );
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

// The product's data arrives after the route: an async computed loads it, and an effect that reads it sets the
// head fields that depend on it with setMeta(). Both end with the page, so a late answer sets no other page's head
export const ProductPage = defineComponent('meta-product', ({ route }) => {
  const product = computed(async (signal) => loadProduct(route!.params.id, signal));
  effect(() => {
    const loaded = product();
    if (loaded) {
      setMeta({ title: loaded.name, description: loaded.summary, image: loaded.photo, author: 'Grace Hopper' });
    }
  });
  return html`<main>
    ${when(product, (p) => html`<h1 class="product">${p().name}</h1>`, {
      loading: html`<h1 class="product">Loading</h1>`,
      failed: html`<p class="product-failed">${String(product.error())}</p>`,
    })}
    <a class="to-home" href="/" @click.prevent=${() => navigate('/')}>Home</a>
  </main>`;
});
