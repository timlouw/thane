# Support desk

Build a support desk: a header that is always shown, with the number of unread tickets and of starred ones, and under it one of three views at a time: the Inbox, the Starred tickets and the Ticket that is open, with its messages and the replies that arrive while it is open. A star or a read mark shows at once everywhere, is saved, and the tickets are then read from the server again.

## The API (`src/api.js`, given; do not change it)

- `fetchTickets(): Promise<{ id: number; subject: string; unread: boolean; starred: boolean }[]>`. May reject with an `Error`.
- `fetchMessages(id: number): Promise<{ id: number; author: string; text: string }[]>`: the messages of a ticket. May reject with an `Error`.
- `setStarred(id: number, starred: boolean): Promise<{ id: number; starred: boolean }>`: saves a ticket's star on the server. May reject with an `Error` (the server declined).
- `markRead(id: number): Promise<{ id: number; unread: boolean }>`: saves on the server that a ticket has been read. May reject with an `Error` (the server declined).
- `watchReplies(id: number, listener: (reply: { id: number; author: string; text: string }) => void): () => void`: opens a live feed of the replies to a ticket. The server calls `listener` with each new reply, after an unknown time. It returns the function that closes the feed. A feed that is not closed stays open on the server.

Answers take an unknown time and can arrive in any order.

## What the page must do

Elements the tests look for carry these `data-testid`s. Text in quotes must appear exactly as written.

1. **Header.** Always on the page, whatever view is shown.
   - `unread-count`: `<n> unread`, the number of tickets that show as unread. `starred-count`: `<n> starred`, the number of tickets that show a star. Both follow what the page shows of the tickets, at once. Before the first answer and after a failed first load they read `0 unread` and `0 starred`.
   - Two buttons, `tab-inbox` and `tab-starred`, that show the Inbox and the Starred view.
   - A button `refresh` that asks `fetchTickets()` again. The lists stay as they are until the answer arrives, then show the answer.
   - `notice`: the message of the last failure, until the user next clicks a `star` or `refresh`. `could not save star: <message>` after a declined star, `could not mark read: <message>` after a declined read mark, `could not refresh: <message>` after a read of the tickets that failed, other than the first (the lists then stay as they are). Otherwise it is empty.
2. **Views.** Under the header, one view is on the page at a time: the Inbox, `inbox`; the Starred view, `starred`; and the Ticket view, `ticket-view`. A view that is not shown is not in the page at all: it is removed, not hidden. The page starts on the Inbox.
3. **Tickets.** Ask `fetchTickets()` when the page loads. The Inbox and the Starred view both show these tickets.
   - Until the first answer arrives, each shows `loading tickets`. If it fails: `tickets error: <message>`, and a button `retry-tickets` that asks again (`loading tickets` until the answer).
   - A ticket is shown as a row: an element of its own (a list item, say) that holds an element `data-testid="ticket"` and, beside that element, a button `star`. The `ticket` element reads the ticket's subject, followed by ` (unread)`, ` (starred)` or ` (unread, starred)` when the ticket is: `Login fails (unread, starred)`, `Invoice missing`. The `star` button reads `unstar` when the ticket is starred and `star` when it is not.
   - Clicking a `ticket` element opens the ticket. Clicking `star` sets or clears the star and opens nothing.
4. **Inbox.** A text input `filter`, empty to begin with, and a row for each ticket whose subject contains the filter's text, letter case ignored, in the order of the server's answer. No row: `no tickets`. The filter keeps its text, and the Inbox its rows, when the user goes to another view and comes back.
5. **Starred.** A row for each ticket that is starred, in the same order; the filter does not apply here. No row: `no starred tickets`. A ticket whose star is cleared here leaves the list at once.
6. **Ticket.** Opening a ticket shows the Ticket view of it.
   - `subject`: the ticket's subject. Beside it, a button `star`, as in a row.
   - `messages`. Ask `fetchMessages(id)` when the ticket is opened. Until the answer: `loading messages`, and no message. Then one element `message` per message, reading `<author>: <text>` (`Ben: I cannot log in`). If it fails: `messages error: <message>`, and a button `retry-messages` that asks again (`loading messages` until the answer).
   - Replies. While the view shows a ticket, a feed of its replies is open: `watchReplies(id, …)`. Each reply shows as a `message` after the loaded messages, in the order the replies arrived. A reply that arrives before the messages have loaded shows once they have.
   - A button `next` opens the ticket that comes after this one in the server's answer (all the tickets, whatever the filter). The last ticket has no `next`.
   - Opening a ticket shows nothing of the one before: `loading messages` until its own messages arrive, and only the messages and replies of the ticket that is open may ever show. Opening a ticket again, after leaving it, starts again: its messages are asked again, and the replies shown before are not.
   - The feed is closed when the view is left (a tab is clicked) and when another ticket is opened. The page never has more than one feed open: the feed of the ticket the view shows, and none while no ticket is open.
7. **Read.** Opening a ticket that shows as unread marks it read: it shows as read at once (its row, the unread count), and `markRead(id)` is called. Opening a ticket that shows as read calls nothing.
8. **Stars.** A click on `star` sets the star of a ticket that shows none and clears the star of one that shows one. The change shows at once everywhere the ticket is shown (its row in each list, the Ticket view, the starred count), and `setStarred(id, starred)` is called with the new value.
9. **Saves.** A star and a read mark are each a save:
   - when the server accepts, ask `fetchTickets()` again, and show that answer when it arrives;
   - when the server declines, the ticket goes back to what the server last gave for it (its star, or its unread mark), and the notice shows the message.
   - From the click (or the opening) until the tickets read after its save arrive, the ticket shows what the user chose: no answer that arrives in between may change it, and it does not go back to the old value for a moment when the save is accepted. When the user changes a star again before its earlier saves have answered, every change is saved (`setStarred` is called for each) and the ticket shows the latest choice, whatever order the answers arrive in.
