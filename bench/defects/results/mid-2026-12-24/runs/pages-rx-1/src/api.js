import { flight } from './flights.js';

export const fetchOrders = (page, search) => flight('fetchOrders', [page, search]);
export const archiveOrder = (id) => flight('archiveOrder', [id]);
