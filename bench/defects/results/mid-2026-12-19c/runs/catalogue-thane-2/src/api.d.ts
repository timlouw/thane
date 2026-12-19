export type Category = 'all' | 'mugs' | 'shirts';
export type Product = { id: number; title: string; price: number };
export type ProductDetail = { id: number; title: string; price: number; description: string };
export function fetchProducts(category: Category): Promise<Product[]>;
export function fetchProduct(id: number): Promise<ProductDetail | null>;
