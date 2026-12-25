import { computed, signal } from 'thane';
import { fetchPeople } from '../api.js';

// The list of people. `people.reload()` asks again; a reload keeps the rows until its answer arrives.
export const people = computed(async () => fetchPeople());

// The picks, newest last. Each pick gets a new token, so picking a person again starts their form afresh.
export const picks = signal<{ id: number; token: number }[]>([]);
let tokens = 0;
export const pick = (id: number) => {
  tokens += 1;
  picks([{ id, token: tokens }]);
};
