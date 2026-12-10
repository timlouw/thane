import type { App } from '../../harness/app.ts';

export const CART = [
  { id: 1, title: 'Blue mug', price: 120, quantity: 2 },
  { id: 2, title: 'Tall mug', price: 150, quantity: 1 },
  { id: 3, title: 'Plain shirt', price: 299.5, quantity: 1 },
];
export const CART_ROWS = ['Blue mug x2 R240.00', 'Tall mug x1 R150.00', 'Plain shirt x1 R299.50'];
/** the cart with other quantities: `withQuantities({ 1: 3 })` has three blue mugs */
export const withQuantities = (quantities: Record<number, number>): typeof CART =>
  CART.map((line) => ({ ...line, quantity: quantities[line.id] ?? line.quantity }));
export const ONE = [{ id: 2, title: 'Tall mug', price: 150, quantity: 1 }];

/** the cart loaded */
export async function loaded(app: App, cart: typeof CART = CART): Promise<void> {
  await app.land('fetchCart:', cart);
}
