import { fetchTickets, fetchMessages } from './api.js';

export const askTickets = (n) =>
  fetchTickets().then(
    (t) => ({ kind: 'ok', tickets: t, message: '' }),
    (e) => ({ kind: 'fail', tickets: [], message: e.message }),
  );

export const askMessages = (id, n) =>
  fetchMessages(id).then(
    (m) => ({ kind: 'ok', messages: m, message: '' }),
    (e) => ({ kind: 'fail', messages: [], message: e.message }),
  );
