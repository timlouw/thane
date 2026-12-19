export type CartLine = { id: number; title: string; price: number; quantity: number };
export function fetchCart(): Promise<CartLine[]>;
export function setQuantity(id: number, quantity: number): Promise<{ id: number; quantity: number }>;
