import type { App } from '../../harness/app.ts';

export const ALL = [
  { id: 1, title: 'Blue mug', price: 120 },
  { id: 2, title: 'Tall mug', price: 150 },
  { id: 3, title: 'Plain shirt', price: 299.5 },
  { id: 4, title: 'Striped shirt', price: 349 },
];
export const MUGS = [ALL[0]!, ALL[1]!];
export const SHIRTS = [ALL[2]!, ALL[3]!];
export const ALL_ROWS = ['Blue mug R120.00', 'Tall mug R150.00', 'Plain shirt R299.50', 'Striped shirt R349.00'];
export const MUG_ROWS = [ALL_ROWS[0]!, ALL_ROWS[1]!];
export const SHIRT_ROWS = [ALL_ROWS[2]!, ALL_ROWS[3]!];
export const D1 = { id: 1, title: 'Blue mug', price: 120, description: 'Holds 300 ml' };
export const D3 = { id: 3, title: 'Plain shirt', price: 299.5, description: 'Cotton, regular fit' };

/** every product loaded */
export async function loaded(app: App): Promise<void> {
  await app.land('fetchProducts:all', ALL);
}

/** every product loaded and one selected, with its detail */
export async function selected(app: App, detail: typeof D1 = D3): Promise<void> {
  await loaded(app);
  await app.clickText('product', detail.title);
  await app.land(`fetchProduct:${detail.id}`, detail);
}
