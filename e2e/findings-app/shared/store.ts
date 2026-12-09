import { signal } from 'thane';
import { expose } from './expose.js';

/** The store every probe imports: signals in a module, and two plain functions that read them. */
export const price = signal(10);
export const currency = signal('EUR');
export const user = signal({ name: 'Ada' });
export const count = signal(0);
export const flag = signal(true);
export const a = signal('A0');
export const b = signal('B0');

/** A plain function, not a signal: it reads two */
export const priceLabel = () => `${price()} ${currency()}`;
/** Follows its argument, and reads a signal of its own */
export const fmt = (n: number) => `${n} ${currency()}`;

expose('store', { price, currency, user, count, flag, a, b });
