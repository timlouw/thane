import { defineComponent, html, when } from 'thane';
import styles from './Products.module.css';
import { ProductGrid } from '../../components/ProductGrid/ProductGrid.js';
import { Loader } from '../../components/Loader/Loader.js';
import { catalogue, products } from '../../state/global-state.js';

export const ProductsPage = defineComponent(() => ({
  template: html`
    <h1 class="productsTitle">Explore Our Products</h1>
    <p class="introText">
      Discover our wide range of products. From tech and clothing to jewelry, find the items you want most.
    </p>
    ${when(catalogue, ProductGrid({ products: products() }), {
      loading: Loader({ text: 'Loading Products...' }),
      failed: html`
        <h1 class="error">There has been an error fetching the products - ${catalogue.error()?.message}</h1>
      `,
    })}
  `,
  styles,
}));
