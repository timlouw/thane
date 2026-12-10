export type Product = { id: number; title: string };
export function fetchProducts(): Promise<Product[]>;
/** Opens a live feed of the product's stock, and returns the function that closes it */
export function watchStock(id: number, listener: (stock: number) => void): () => void;
