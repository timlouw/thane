import { flight } from './flights.js';

export const fetchTasks = () => flight('fetchTasks', []);
export const renameTask = (id, title) => flight('renameTask', [id, title]);
export const setDone = (id, done) => flight('setDone', [id, done]);
export const deleteTask = (id) => flight('deleteTask', [id]);
export const restoreTask = (id) => flight('restoreTask', [id]);
