import { computed, signal } from 'thane';
import { fetchPeople } from '../api.js';

export const people = computed(async () => await fetchPeople());

// The profiles with a save in the air: it outlives the form that started it
export const savingIds = signal<readonly number[]>([]);
