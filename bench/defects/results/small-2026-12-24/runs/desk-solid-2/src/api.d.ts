export type Ticket = { id: number; subject: string; unread: boolean; starred: boolean };
export type Message = { id: number; author: string; text: string };
export function fetchTickets(): Promise<Ticket[]>;
export function fetchMessages(id: number): Promise<Message[]>;
export function setStarred(id: number, starred: boolean): Promise<{ id: number; starred: boolean }>;
export function markRead(id: number): Promise<{ id: number; unread: boolean }>;
/** Opens a live feed of the replies to a ticket, and returns the function that closes it */
export function watchReplies(id: number, listener: (reply: Message) => void): () => void;
