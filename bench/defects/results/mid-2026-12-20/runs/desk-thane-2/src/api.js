import { feed, flight } from './flights.js';

export const fetchTickets = () => flight('fetchTickets', []);
export const fetchMessages = (id) => flight('fetchMessages', [id]);
export const setStarred = (id, starred) => flight('setStarred', [id, starred]);
export const markRead = (id) => flight('markRead', [id]);
export const watchReplies = (id, listener) => feed('watchReplies', [id], listener);
