# Live stock

Build a stock watcher: a list of products, and a panel that shows the live stock of the product picked, fed by the server for as long as the panel shows it.

## The API (`src/api.js`, given; do not change it)

- `fetchProducts(): Promise<{ id: number; title: string }[]>`. May reject with an `Error`.
- `watchStock(id: number, listener: (stock: number) => void): () => void`: opens a live feed of the product's stock. The server calls `listener` with each new figure; the first comes after an unknown time. It returns the function that closes the feed. A feed that is not closed stays open on the server.

## What the page must do

Elements the tests look for carry these `data-testid`s. Text in quotes must appear exactly as written.

1. **Products**, `products`.
   - Ask `fetchProducts()` when the page loads. Until it answers: `loading products`.
   - Then one row per product, `data-testid="product"`, reading its title.
   - If it fails: `products error: <message>`, and a button `retry-products` that asks again (`loading products` until the answer).
2. **Panel**, `panel`.
   - No product picked: `pick a product`. Clicking a row picks its product and opens the panel on it.
   - The panel of a product reads `watching <title>`, and opens a feed with `watchStock(id, …)`.
   - `stock`: `stock: …` until the feed's first figure, then `stock: <n>` for the latest figure, or `stock: sold out` when the latest figure is 0.
   - `updates`: `<n> updates`, the number of figures the panel has received for the product since it was picked (`1 update` for one). It starts at `0 updates` each time a product is picked.
   - `badge`: an element reading `low stock` while the latest figure is 1, 2 or 3. Otherwise there is no `badge` element.
3. **Close.** A button `close` in the panel closes it: the panel goes back to `pick a product`, and no product is picked.
4. **Pause.** A button `pause` in the panel reads `pause`. Clicking it closes the feed: the panel keeps showing the latest figure and the updates so far, and the button reads `resume`. Clicking it again opens a new feed for the product, and the figures carry on from there. A product that is picked is always watched to begin with: the button reads `pause`.
5. **One feed.** The page never has more than one feed open: the feed of the product the panel shows, and none while the panel is closed or paused. Picking another product closes the feed of the one before and shows nothing of it: `stock: …`, `0 updates` and no badge until the new feed's first figure. Picking the product the panel already shows changes nothing.
6. A figure is never shown for a product other than the one it belongs to.
