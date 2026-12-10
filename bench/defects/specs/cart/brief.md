# Cart

Build a shopping cart whose quantities are saved on the server: a change shows at once, is saved, and the cart is then read from the server again.

## The API (`src/api.js`, given; do not change it)

- `fetchCart(): Promise<{ id: number; title: string; price: number; quantity: number }[]>`. May reject with an `Error`.
- `setQuantity(id: number, quantity: number): Promise<{ id: number; quantity: number }>`: saves a line's quantity on the server. May reject with an `Error` (the server declined).

Answers take an unknown time and can arrive in any order.

## What the page must do

Elements the tests look for carry these `data-testid`s. Text in quotes must appear exactly as written. A price is shown as `R` and the number with two decimals: `R120.00`.

1. **Cart**, `cart`.
   - Ask `fetchCart()` when the page loads. Until its first answer arrives: `loading cart`.
   - If that fails: `cart error: <message>`, and a button `retry-cart` that asks again (`loading cart` until the answer).
   - Then one line per product whose quantity is above 0. Each line sits in an element of its own (a list item, say) that holds an element `data-testid="line"` reading `<title> x<quantity> <line price>` (`Blue mug x2 R240.00`: the line price is price × quantity) and, beside that element, two buttons, `more` and `less`.
   - No line above 0: `cart is empty`.
2. **Changing a quantity.** `more` adds one to its line's quantity and `less` takes one away. A click:
   - shows the new quantity at once, before the server answers: in the line, in the total and in the count (a line that reaches 0 disappears at once);
   - calls `setQuantity(id, quantity)` with the new quantity;
   - when the server accepts, asks `fetchCart()` again, and shows that answer when it arrives;
   - when the server declines, puts the line back to the quantity the server last gave for it.
3. **What a changed line shows.** From the click until the cart read after its save arrives, the line shows the quantity the user chose: no answer that arrives in between may change it, and it does not go back to the old quantity for a moment when the save is accepted. When the user changes a line again before its earlier saves have answered, every change is saved (`setQuantity` is called for each) and the line shows the latest choice, whatever order the answers arrive in.
4. **Status**, `status`. It reads `saving` while any save is in the air. Otherwise it reads the message of the last failure, `could not save: <message>` after a declined save or `could not refresh: <message>` after a failed refresh, until the next change or refresh starts. Otherwise it is empty.
5. **Total**, `total`: `Total: <sum of the line prices shown>` (`Total: R539.50`). **Count**, `count`: `<n> items`, the sum of the quantities shown (`1 item` for one). Both follow what the lines show, at once. Before the first answer and after a failed first load they read `Total: R0.00` and `0 items`.
6. **Refresh.** A button `refresh` asks `fetchCart()` again. The lines stay as they are until the answer arrives, then show the answer. If it fails, the lines stay as they are.
