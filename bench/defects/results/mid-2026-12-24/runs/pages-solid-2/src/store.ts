import { createMemo, createSignal } from 'solid-js';
import { archiveOrder, fetchOrders, type OrderPage } from './api.js';

/** the latest read of one page of one search */
type Read = { pending: boolean; error: string | null };

const keyOf = (page: number, search: string): string => JSON.stringify([page, search]);
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createOrders() {
  // Plain data, so that a handler or an answer always sees what was written last;
  // `changed` tells the page to look at it again.
  let page = 1;
  let search = '';
  let notice = '';
  // Both maps are replaced by `refresh`, so an answer asked for before it lands in a dropped one.
  let kept = new Map<string, OrderPage>();
  let reads = new Map<string, Read>();
  /** orders whose archive is in the air or was accepted */
  const archived = new Set<number>();

  const [version, setVersion] = createSignal(0);
  const changed = () => {
    setVersion((v) => v + 1);
  };

  const view = createMemo(() => {
    version();
    const key = keyOf(page, search);
    const answer = kept.get(key);
    const read = reads.get(key);
    return {
      page,
      rows: answer?.rows.filter((order) => !archived.has(order.id)),
      total: answer?.total,
      pages: answer && Math.max(1, Math.ceil(answer.total / 5)),
      pending: read?.pending ?? false,
      error: read?.error ?? null,
      notice,
    };
  });

  /** reads the page shown */
  function load() {
    const key = keyOf(page, search);
    const answers = kept;
    const latest = reads;
    const read: Read = { pending: true, error: null };
    latest.set(key, read);
    changed();
    fetchOrders(page, search).then(
      (answer) => {
        // an answer overtaken by a later read of the same page is out of date
        if (latest.get(key) !== read) return;
        answers.set(key, answer);
        latest.set(key, { pending: false, error: null });
        changed();
      },
      (error: unknown) => {
        if (latest.get(key) !== read) return;
        latest.set(key, { pending: false, error: messageOf(error) });
        changed();
      },
    );
  }

  return {
    view,
    load,
    search(text: string) {
      search = text;
      page = 1;
      load();
    },
    turn(by: 1 | -1) {
      page = Math.max(1, page + by);
      load();
    },
    refresh() {
      kept = new Map();
      reads = new Map();
      notice = '';
      load();
    },
    archive(id: number) {
      if (archived.has(id)) return;
      archived.add(id);
      notice = '';
      changed();
      archiveOrder(id).then(
        () => {
          load();
        },
        (error: unknown) => {
          archived.delete(id);
          notice = `could not archive #${id}: ${messageOf(error)}`;
          changed();
        },
      );
    },
  };
}
