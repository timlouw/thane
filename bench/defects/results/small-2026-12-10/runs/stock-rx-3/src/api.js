import { feed, flight } from './flights.js';

export const fetchProducts = () => flight('fetchProducts', []);
export const watchStock = (id, listener) => feed('watchStock', [id], listener);
