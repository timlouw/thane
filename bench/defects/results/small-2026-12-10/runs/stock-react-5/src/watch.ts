/** What the panel shows: the product picked, whether its feed is paused, its latest figure and the updates so far */
export interface Watch {
  productId: number | null;
  paused: boolean;
  stock: number | null;
  updates: number;
}

export const idle: Watch = { productId: null, paused: false, stock: null, updates: 0 };

export type WatchAction =
  | { type: 'pick'; id: number }
  | { type: 'close' }
  | { type: 'togglePause' }
  | { type: 'figure'; id: number; stock: number };

export function watchReducer(state: Watch, action: WatchAction): Watch {
  switch (action.type) {
    case 'pick':
      // picking the product already shown changes nothing; another product starts fresh and watched
      return action.id === state.productId
        ? state
        : { productId: action.id, paused: false, stock: null, updates: 0 };
    case 'close':
      return idle;
    case 'togglePause':
      return state.productId === null ? state : { ...state, paused: !state.paused };
    case 'figure':
      // a figure only counts for the product it belongs to
      return action.id === state.productId
        ? { ...state, stock: action.stock, updates: state.updates + 1 }
        : state;
  }
}

export function stockText(stock: number | null): string {
  if (stock === null) return 'stock: …';
  if (stock === 0) return 'stock: sold out';
  return `stock: ${stock}`;
}

export function updatesText(updates: number): string {
  return updates === 1 ? '1 update' : `${updates} updates`;
}

export function isLowStock(stock: number | null): boolean {
  return stock !== null && stock >= 1 && stock <= 3;
}
