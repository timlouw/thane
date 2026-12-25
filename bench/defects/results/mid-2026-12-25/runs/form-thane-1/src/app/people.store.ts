import { computed, signal } from 'thane';
import { fetchPeople } from '../api.js';

export const people = computed(async () => fetchPeople());

// The ids of the saves in the air: it outlives the form that started a save
export const savesInAir = signal<number[]>([]);
