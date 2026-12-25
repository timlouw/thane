import { flight } from './flights.js';

export const fetchPeople = () => flight('fetchPeople', []);
export const fetchPerson = (id) => flight('fetchPerson', [id]);
export const savePerson = (id, name, email) => flight('savePerson', [id, name, email]);
