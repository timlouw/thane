import { flight } from './flights.js';

export const fetchCart = () => flight('fetchCart', []);
export const setQuantity = (id, quantity) => flight('setQuantity', [id, quantity]);
