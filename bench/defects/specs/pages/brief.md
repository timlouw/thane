# Orders

Build a list of orders that is read from the server one page at a time and keeps what it has read: a page shown before shows again at once while it is read again. Orders can be searched and archived.

## The API (`src/api.js`, given; do not change it)

- `fetchOrders(page: number, search: string): Promise<{ rows: { id: number; customer: string; amount: number }[]; total: number }>`: page `page` (the first is 1, five orders to a page) of the orders that match `search` (`""` matches every order), and `total`, how many orders match in all. May reject with an `Error`.
- `archiveOrder(id: number): Promise<{ id: number }>`: archives an order on the server. An order archived is in no answer the server gives after. May reject with an `Error` (the server declined).

Answers take an unknown time and can arrive in any order.

## What the page must do

Elements the tests look for carry these `data-testid`s. Text in quotes must appear exactly as written. An amount is shown as `R` and the number with two decimals: `R120.00`.

1. **Search**, an input `search`, empty at first. The list follows it as it is typed: every change of its text shows page 1 of the orders that match the new text, which is given to `fetchOrders` as it is. It asks at once, at every change: nothing waits for the typing to stop (no debounce).
2. **Reading a page.** Every time a page is shown (when the page loads, and after `prev`, `next`, a change of the search, `retry` and `refresh`) the app asks `fetchOrders(page, search)` for it.
   - The latest answer for a page and search is kept. A page that has a kept answer shows it at once, while it is read again, and the new answer takes its place when it arrives.
   - Only an answer for the page and the search shown may ever show, in the list, the pager and the count.
3. **List**, `orders`.
   - An answer shows one row per order. Each row sits in an element of its own (a list item, say) that holds an element `data-testid="order"` reading `#<id> <customer> <amount>` (`#101 Ann Lee R120.00`) and, beside that element, a button `archive`. No row to show: `no orders`.
   - A page that has no kept answer shows `loading orders` until its answer arrives, and no rows.
   - If the read of a page that has no kept answer fails: `could not load orders: <message>`, and no rows.
4. **Status**, `status`, always on the page. It reads `refreshing` while the list shows a kept answer and the page is being read again. If that read fails, the rows stay and it reads `could not refresh: <message>`. Otherwise it is empty.
5. **Retry.** While the latest read of the page shown has failed, and only then, a button `retry` is on the page. It reads the page again. A failed page that is left and come back to is read again as well.
6. **Pages.** Buttons `prev` and `next` show the page before and the page after. A page holds five orders: the number of pages is the total divided by 5 and rounded up, and at least 1.
   - `prev` is disabled (it has the `disabled` attribute) on page 1. `next` is disabled unless the list shows an answer and there is a page after the one shown.
   - **Pager**, `pager`: `Page <n> of <pages>` (`Page 2 of 3`) while the list shows an answer, from that answer's total, and `Page <n>` (`Page 2`) while it shows none.
   - **Count**, `count`: `<total> orders` (`12 orders`, `1 order`) from the answer the list shows, and empty while it shows none.
7. **Refresh.** A button `refresh` drops every answer that was kept, of every page and every search, and reads the page shown again: it shows `loading orders` until the answer arrives.
8. **Archive.** A row's `archive` button:
   - takes the row off the list at once, and calls `archiveOrder(id)`;
   - an order whose archive is in the air or was accepted never shows again, whatever answer arrives and whatever was kept;
   - when the server accepts, the page shown at that moment is read again (the rows after the archived order move up, and the pager and the count follow the new answer);
   - when the server declines, the row is back, and `notice` reads `could not archive #<id>: <message>` until the next archive starts or `refresh` is clicked.
   - **Notice**, `notice`, always on the page: empty when there is no such message.
