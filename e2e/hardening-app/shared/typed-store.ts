import { computed, signal } from 'thane';

/**
 * A store module as an app writes one: signals, a computed, a plain function that reads them, an object that
 * holds some, and a plain value. The signals-by-type probe reads each in a template, where only the type of a
 * name says which it is.
 */
export const stock = signal(3);
export const low = computed(() => stock() < 2);
export const stockLabel = (): string => `${stock()} left`;
export const cart = {
  count: signal(1),
  total: computed(() => stock() * 2),
  describe: (): string => `cart of ${stock()}`,
};
export const tags = ['a', 'b'];
