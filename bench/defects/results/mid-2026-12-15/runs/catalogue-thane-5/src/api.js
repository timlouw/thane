import { flight } from './flights.js';

export const fetchProducts = (category) => flight('fetchProducts', [category]);
export const fetchProduct = (id) => flight('fetchProduct', [id]);
