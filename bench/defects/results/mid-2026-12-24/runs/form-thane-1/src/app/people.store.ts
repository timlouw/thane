import { computed, signal } from 'thane';
import { fetchPeople } from '../api.js';

export const people = computed(async () => await fetchPeople());

// The ids of the people whose save is in the air: it outlives the form that started the save
export const inFlight = signal<readonly number[]>([]);
