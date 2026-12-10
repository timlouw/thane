# Product catalogue

Build a product catalogue: a category filter, the list of that category's products with a count, and the detail of the product selected.

## The API (`src/api.js`, given; do not change it)

- `fetchProducts(category: "all" | "mugs" | "shirts"): Promise<{ id: number; title: string; price: number }[]>`. May reject with an `Error`.
- `fetchProduct(id: number): Promise<{ id: number; title: string; price: number; description: string } | null>`: `null` when there is no such product. May reject with an `Error`.

Answers take an unknown time and can arrive in any order.

## What the page must do

Elements the tests look for carry these `data-testid`s. Text in quotes must appear exactly as written. A price is shown as `R` and the number with two decimals: `R120.00`.

1. **Filter.** Three buttons, `category-all`, `category-mugs` and `category-shirts`. The category starts as `all`.
2. **List**, `list`.
   - Ask `fetchProducts(category)` for the current category. Until its answer arrives after the page loads, the category changes or `retry-list` is clicked, the list shows `loading <category>` (`loading mugs`) and no products.
   - Then one row per product, `data-testid="product"`, reading `<title> <price>`: `Blue mug R120.00`. An answer with no products shows `no products`.
   - If it fails: `list error: <message>`, and a button `retry-list` that asks `fetchProducts(category)` again.
   - Only the answer for the current category may ever show.
3. **Count**, `count`: `<n> products` for the rows the list shows now (`1 product` for one). While the list shows no rows (loading, failed, no products) it reads `0 products`.
4. **Detail**, `detail`.
   - Nothing selected: `select a product`. Clicking a row selects its product.
   - When a product is selected, ask `fetchProduct(id)`. Until it answers: `loading #<id>`, and nothing of the product selected before.
   - A product: its title, its price and its description.
   - `null`: `detail error: product #<id> not found`. A failure: `detail error: <message>`.
   - While a product is selected, a button `retry-detail` asks `fetchProduct(id)` again: the detail shows `loading #<id>` until it answers, and then the answer replaces what was shown.
   - Only the answer for the currently selected product may ever show.
5. **The selected row.** The row of the selected product has the attribute `aria-current="true"`; no other row has `aria-current="true"`.
6. **The selection follows the list.** When the list shows the rows of a category and the selected product is not among them, nothing is selected any more: the detail goes back to `select a product`. While the list is loading or has failed, the selection stays as it is.
7. A failure in the list never changes the detail, and a failure in the detail never changes the list.
