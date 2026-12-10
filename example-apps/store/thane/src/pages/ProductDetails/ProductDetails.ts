import { defineComponent, definePage, html, when } from 'thane';
import styles from './ProductDetails.module.css';
import { Loader } from '../../components/Loader/Loader.js';
import { addToCart, catalogue, products } from '../../state/global-state.js';

// Shown once the catalogue is in, so its setup finds the product. The product is a signal, or undefined for an id
// no product has: when() shows its branch while there is one
const ProductDetails = defineComponent<{ productID: string }>(({ props }) => {
  const productSignal = products().find((p) => p().id.toString() === props.productID);

  return html`
    <div class="productDetailContainer">
      ${when(
        productSignal,
        (product) => html`
          <div class="productImageContainer">
            <img src=${product().image} alt=${product().title} class="productDetailImage" />
          </div>
          <div class="productInfo">
            <h1 class="productTitle">${product().title}</h1>
            <p class="productPrice">R${product().price}</p>
            <p class="productDescription">${product().description}</p>
            <p class="productCategory">Category: ${product().category}</p>
            <button class="addToCartButton" class:added=${product().cartCount > 0} @click=${addToCart(product().id)}>
              <span>${product().cartCount > 0 ? 'Added to Cart' : 'Add to Cart'}</span>
              <img class="addToCartIcon" src="/assets/icons/add-to-cart.svg" alt="Add to cart icon" />
              ${when(product().cartCount > 0, html`<span class="cartCounter">${product().cartCount}</span>`)}
            </button>
          </div>
        `,
        html`<p>The product you are looking for does not exist.</p>`,
      )}
    </div>
  `;
});

// The page of its route: the pattern types route.params
export const ProductDetailsPage = definePage('/product-details/:productID', ({ route }) => ({
  template: html`
    ${when(catalogue, ProductDetails({ productID: route.params.productID }), {
      loading: Loader({ text: 'Loading Product...' }),
      failed: html`<p>The product could not be loaded.</p>`,
    })}
  `,
  styles,
}));
