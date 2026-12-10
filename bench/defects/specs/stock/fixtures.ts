import type { App } from '../../harness/app.ts';

export const PRODUCTS = [
  { id: 1, title: 'Blue mug' },
  { id: 2, title: 'Tall mug' },
  { id: 3, title: 'Plain shirt' },
];
export const TITLES = ['Blue mug', 'Tall mug', 'Plain shirt'];

/** the products loaded */
export async function loaded(app: App): Promise<void> {
  await app.land('fetchProducts:', PRODUCTS);
}

/** the products loaded and one picked */
export async function picked(app: App, title = 'Blue mug'): Promise<void> {
  await loaded(app);
  await app.clickText('product', title);
}
