import type { Signal } from 'thane';

/**
 * A function that writes `into`, made by another module than the computeds that call it (the writeInComputed
 * probe): the build does not follow it, and a development build reports the write as it runs.
 */
export const recordInto =
  (into: Signal<number>) =>
  (value: number): number =>
    into(value);
