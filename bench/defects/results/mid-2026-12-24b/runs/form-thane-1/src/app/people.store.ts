import { computed, signal } from 'thane';
import { fetchPeople } from '../api.js';

export const people = computed(async () => await fetchPeople());

// The ids whose save is in the air, kept here because it outlives the form that started it
export const savingIds = signal<number[]>([]);
