import { fetchOrders, type OrderPage } from '../api.js';

// The latest answer of each page and search. Latest means asked last, whichever order they arrive in
const kept = new Map<string, { asked: number; answer: OrderPage }>();
let asked = 0;
let dropped = 0; // requests up to this number were dropped by a refresh

export const keptPage = (page: number, search: string) => kept.get(`${page},${search}`)?.answer;

export const dropPages = () => {
  kept.clear();
  dropped = asked;
};

export const readPage = async (page: number, search: string) => {
  const key = `${page},${search}`;
  const number = ++asked;
  const answer = await fetchOrders(page, search);
  if (number > dropped && number > (kept.get(key)?.asked ?? 0)) kept.set(key, { asked: number, answer });
};
