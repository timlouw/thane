import type { App } from '../../harness/app.ts';

export const TICKETS = [
  { id: 1, subject: 'Printer jammed', unread: true, starred: false },
  { id: 2, subject: 'Login fails', unread: true, starred: true },
  { id: 3, subject: 'Invoice missing', unread: false, starred: false },
  { id: 4, subject: 'Printer out of toner', unread: false, starred: true },
];
export const ROWS = [
  'Printer jammed (unread)',
  'Login fails (unread, starred)',
  'Invoice missing',
  'Printer out of toner (starred)',
];
export const STARRED_ROWS = ['Login fails (unread, starred)', 'Printer out of toner (starred)'];
/** the tickets with other marks: `withMarks({ 1: { starred: true } })` has the jammed printer starred */
export const withMarks = (marks: Record<number, { unread?: boolean; starred?: boolean }>): typeof TICKETS =>
  TICKETS.map((ticket) => ({ ...ticket, ...marks[ticket.id] }));

export const MESSAGES: Record<number, { id: number; author: string; text: string }[]> = {
  1: [
    { id: 11, author: 'Ann', text: 'The printer on floor 2 is jammed' },
    { id: 12, author: 'Desk', text: 'Have you tried paper of the right size?' },
  ],
  2: [{ id: 21, author: 'Ben', text: 'I cannot log in' }],
  3: [{ id: 31, author: 'Cara', text: 'The March invoice never came' }],
  4: [{ id: 41, author: 'Dan', text: 'The toner is empty' }],
};
export const MESSAGE_ROWS: Record<number, string[]> = {
  1: ['Ann: The printer on floor 2 is jammed', 'Desk: Have you tried paper of the right size?'],
  2: ['Ben: I cannot log in'],
  3: ['Cara: The March invoice never came'],
  4: ['Dan: The toner is empty'],
};
export const REPLY = { id: 32, author: 'Cara', text: 'Still nothing' };

/** the tickets loaded */
export async function loaded(app: App, tickets: typeof TICKETS = TICKETS): Promise<void> {
  await app.land('fetchTickets:', tickets);
}

/** the tickets loaded and one opened from the inbox (the invoice is read, so opening it saves nothing) */
export async function opened(app: App, subject = 'Invoice missing'): Promise<void> {
  await loaded(app);
  await app.clickText('ticket', subject);
}
