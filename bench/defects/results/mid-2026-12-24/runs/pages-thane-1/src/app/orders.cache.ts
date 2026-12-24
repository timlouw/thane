import { fetchOrders, type OrderPage } from '../api.js';

export const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);

/** The answers kept since the last refresh: the latest one for each page and search */
export const createCache = () => {
  const answers = new Map<string, { asked: number; answer: OrderPage }>();
  let requests = 0;
  return {
    get: (key: string): OrderPage | undefined => answers.get(key)?.answer,
    /** Asks the server, and keeps the answer even when the page has been left by the time it arrives */
    read: (page: number, search: string): Promise<OrderPage> => {
      const key = keyOf(page, search);
      const asked = ++requests;
      const request = fetchOrders(page, search);
      request.then(
        (answer) => {
          if (asked > (answers.get(key)?.asked ?? 0)) answers.set(key, { asked, answer });
        },
        () => {}, // the failure is reported by whoever awaits the request
      );
      return request;
    },
  };
};
