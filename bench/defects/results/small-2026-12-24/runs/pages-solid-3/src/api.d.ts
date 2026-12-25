export type Order = { id: number; customer: string; amount: number };
export type OrderPage = { rows: Order[]; total: number };
export function fetchOrders(page: number, search: string): Promise<OrderPage>;
export function archiveOrder(id: number): Promise<{ id: number }>;
