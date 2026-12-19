import type { App } from '../../harness/app.ts';

export type Order = { id: number; customer: string; amount: number };

/** every order on the server: three pages */
export const ORDERS: Order[] = [
  { id: 101, customer: 'Ann Lee', amount: 120 },
  { id: 102, customer: 'Ben Cole', amount: 85.5 },
  { id: 103, customer: 'Cara Diaz', amount: 240 },
  { id: 104, customer: 'Dan Lee', amount: 60 },
  { id: 105, customer: 'Eve Moss', amount: 310.25 },
  { id: 106, customer: 'Finn Park', amount: 45 },
  { id: 107, customer: 'Gail Lee', amount: 99.99 },
  { id: 108, customer: 'Hugo Ross', amount: 150 },
  { id: 109, customer: 'Iris Shaw', amount: 75 },
  { id: 110, customer: 'Jack Tate', amount: 200 },
  { id: 111, customer: 'Kim Lee', amount: 130 },
  { id: 112, customer: 'Liam Vos', amount: 55.5 },
];
const matching = (text: string): Order[] => ORDERS.filter((order) => order.customer.toLowerCase().includes(text));
/** the orders that match `lee`: one page of four */
export const LEE = matching('lee');
/** the orders that match `le`: one page of five */
export const LE = matching('le');
/** every order but these */
export const without = (...ids: number[]): Order[] => ORDERS.filter((order) => !ids.includes(order.id));

/** the server's answer for page `n` of these orders */
export const page = (n: number, orders: Order[] = ORDERS): { rows: Order[]; total: number } => ({
  rows: orders.slice((n - 1) * 5, n * 5),
  total: orders.length,
});
/** a row as the list shows it */
export const row = (order: Order): string => `#${order.id} ${order.customer} R${order.amount.toFixed(2)}`;
/** the rows the list shows for page `n` of these orders */
export const rowsOf = (n: number, orders: Order[] = ORDERS): string[] => page(n, orders).rows.map(row);
/** the rows of these orders, by id */
export const rowsOfIds = (...ids: number[]): string[] => ids.map((id) => row(ORDERS.find((order) => order.id === id)!));
/** the key of the request for a page */
export const read = (n: number, search = ''): string => `fetchOrders:${n},${search}`;

/** the first page loaded */
export async function loaded(app: App): Promise<void> {
  await app.land(read(1), page(1));
}
