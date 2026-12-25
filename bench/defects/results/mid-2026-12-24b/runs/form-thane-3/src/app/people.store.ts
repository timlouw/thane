import { computed, signal } from 'thane';
import { fetchPeople } from '../api.js';

export const people = computed(async () => await fetchPeople());

/** The person picked: none or one, a list so that each pick gets its own form */
export const picked = signal<{ id: number }[]>([]);
export const pick = (id: number) => {
  if (picked()[0]?.id !== id) picked([{ id }]);
};

/** The people with a save in the air, whether or not their form is still shown */
export const inAir = signal<number[]>([]);
