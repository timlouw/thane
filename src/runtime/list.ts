/**
 * The rows of a `repeat()`: made, updated, moved and removed so that they are the list's items.
 */

import type { ReadonlySignal } from './types.js';

/** Defined by a production build: false when no list of the app asks for its rows' positions. */
declare const __THANE_ROW_INDEX__: boolean | undefined;
/** Defined by a production build: false when every list of the app keys its rows by a property's name. */
declare const __THANE_KEY_FUNCTIONS__: boolean | undefined;
/** False in a production build, which leaves the development checks out. */
declare const __THANE_DEV__: boolean | undefined;

// The build's constants. The bundler inlines each, and the code a false one guards is left out.
/** Whether a list may ask for its rows' positions */
const ROW_INDEX = typeof __THANE_ROW_INDEX__ === 'undefined' || __THANE_ROW_INDEX__;
/** Whether a list may key its rows by a function (the index, without a key); otherwise every key is a name */
const KEY_FUNCTIONS = typeof __THANE_KEY_FUNCTIONS__ === 'undefined' || __THANE_KEY_FUNCTIONS__;

type Key = string | number;
type KeyFunction<T> = (item: T, index: number) => Key;

/** What is kept of one row. The compiled code makes it, with what the row's own update keeps in it. */
export interface Row<T> {
  /** Its element, one for each row */
  el: Element;
  /** The item it shows, and that item's key */
  value: T;
  key: Key;
  /** Its position: only in a list whose rows read it */
  i?: number;
  /** Shows another item of the same key. The rows of a list may share the function, so it is given the row */
  update: (item: T, index: number, row: Row<T>) => void;
  /** What ends with the row: only in a list whose rows have such things */
  cleanups?: (() => void)[];
}

/** Makes the rows of `items[from]` up to `items[to]`, in the page before `before` and in `rows` as its last ones */
export type CreateRows<T> = (rows: Row<T>[], items: readonly T[], from: number, to: number, before: ChildNode) => void;

/** How many rows are cloned at once */
const BATCH = 16;

/** Puts a node into the page. `before.before(node)` does the same, and took a list of 10,000 rows 3% more script time */
const put = (node: Node, before: ChildNode): void => void before.parentNode!.insertBefore(node, before);

/**
 * @internal — Makes the rows of a list whose rows have nothing to clean up: clones of `row`, sixteen at a time
 * where there are as many, each filled by `bind` before it goes into the page.
 */
export const __batchRows = <T>(row: Element, bind: (el: Element, item: T, index: number) => Row<T>): CreateRows<T> => {
  let batch: DocumentFragment | undefined;
  return (rows, items, i, to, before) => {
    let shown = rows.length;
    try {
      while (i < to) {
        let nodes: Element | DocumentFragment;
        if (to - i < BATCH) {
          nodes = row.cloneNode(true) as Element;
          rows.push(bind(nodes, items[i]!, i++));
        } else {
          if (!batch) {
            // In the document of the row's template, which is not the page's: rows are filled there in less time than
            // as nodes of the page (a list of 10,000: 5% of its script time)
            batch = row.ownerDocument.createDocumentFragment();
            for (let n = BATCH; n--;) batch.append(row.cloneNode(true));
          }
          nodes = batch.cloneNode(true) as DocumentFragment;
          for (let el = nodes.firstElementChild; el; el = el.nextElementSibling) rows.push(bind(el, items[i]!, i++));
        }
        put(nodes, before);
        shown = rows.length;
      }
    } finally {
      // When a row threw, the others of its batch did not go into the page either
      rows.length = shown;
    }
  };
};

/** @internal — Makes the rows of any other list one by one: `create` puts the row before `before` itself. */
export const __eachRow =
  <T>(create: (item: T, index: number, before: ChildNode) => Row<T>): CreateRows<T> =>
  (rows, items, i, to, before) => {
    for (; i < to; i++) rows.push(create(items[i]!, i, before));
  };

/** @internal — Ends what the rows own: their subscriptions, their children, the lists in them. */
export const __endRows = (rows: readonly Row<any>[]): void => {
  for (const { cleanups } of rows) if (cleanups) for (const cleanup of cleanups) cleanup();
};

/**
 * Development builds: a key that two items have is an error, for neither row would be known from the other. It stands
 * here, not in the list: the bundler leaves out a module's function that nothing calls, and keeps a function's.
 */
const refuseSharedKeys = <T>(items: readonly T[], keyOf: KeyFunction<T>): void => {
  const seen = new Set<Key>();
  items.forEach((item, i) => {
    const key = keyOf(item, i);
    if (seen.has(key)) {
      throw new Error(
        '[thane] Two items of a repeat() have the key ' +
          JSON.stringify(key) +
          ', the second at index ' +
          i +
          '. A row is found again by its key: give each item one of its own, or leave out an item that comes twice.',
      );
    }
    seen.add(key);
  });
};

/**
 * @internal — The function that shows a list's items: called with them, it makes, updates, moves and removes rows,
 * which stand before `anchor`, until the rows are the items, in their order. A row is found again by its key: a
 * property's name, or a function of the item and its index. `rows` is the list's own array, empty to start with, and
 * holds the rows in the page's order; `trackIndex` is for rows that read their position.
 */
export const __list = <T>(
  rows: Row<T>[],
  anchor: ChildNode,
  create: CreateRows<T>,
  key: KeyFunction<T> | string,
  trackIndex?: boolean,
): ((items: readonly T[] | null | undefined) => void) => {
  const container = anchor.parentNode as Element;
  const keyOf: KeyFunction<T> = !KEY_FUNCTIONS || typeof key === 'string' ? (item) => item[key as keyof T] as Key : key;
  const update = (row: Row<T>, item: T, index: number): void => {
    row.value = item;
    if (ROW_INDEX && trackIndex) row.i = index;
    row.update(item, index, row);
  };
  /** Whether the row is this item's. If so it shows the item from here on; the same item needs nothing */
  const shows = (row: Row<T>, item: T, index: number): boolean => {
    if (row.value === item) return true;
    if (row.key !== keyOf(item, index)) return false;
    update(row, item, index);
    return true;
  };

  return (given) => {
    const items = given ?? [];
    // What is left to look at: the rows from `start` up to `oldEnd`, and the items from `start` up to `end`
    let start = 0;
    let oldEnd = rows.length;
    let end = items.length;

    // From both ends, the rows that stay where they are. What remains is where the list changed
    for (;;) {
      while (start < oldEnd && start < end && shows(rows[start]!, items[start]!, start)) start++;
      while (start < oldEnd && start < end && shows(rows[oldEnd - 1]!, items[end - 1]!, end - 1)) (oldEnd--, end--);
      if (oldEnd - start < 3 || end - start < 2) break;
      // Two rows that changed places, and the turned order of a list that is sorted the other way
      const first = rows[start]!;
      const last = rows[oldEnd - 1]!;
      if (!shows(last, items[start]!, start) || !shows(first, items[end - 1]!, end - 1)) break;
      const after = last.el.nextSibling!;
      put(last.el, first.el);
      put(first.el, after);
      rows[start++] = last;
      rows[--oldEnd] = first;
      end--;
    }

    if (start < oldEnd || start < end) {
      if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) refuseSharedKeys(items, keyOf);
      const old = rows.splice(start, oldEnd - start);
      // The rows after the change step aside while new ones are added at the end
      const after = start < end ? rows.splice(start) : [];
      const before = (after[0] ?? rows[start])?.el ?? anchor;
      const kept = new Map<Key, Row<T>>();
      let gone = old;
      if (old[0] && start < end) {
        const wanted = new Set<Key>();
        for (let i = start; i < end; i++) wanted.add(keyOf(items[i]!, i));
        // One row for each key: a second one of a key goes, or nothing would find it again
        gone = old.filter((row) => !wanted.delete(row.key) || !kept.set(row.key, row));
      }
      try {
        __endRows(gone);
        // A container that held nothing but these rows and the anchor is emptied in one step. The rows are the nodes
        // just before the anchor, so that is when its first node is the first row and its last node the anchor
        if (before === anchor && !kept.size && container.firstChild === gone[0]?.el && container.lastChild === anchor) {
          anchor.remove();
          container.textContent = '';
          container.append(anchor);
        } else for (const row of gone) row.el.remove();

        if (!kept.size) {
          // A container on the page that holds nothing but the list is moved onto its own place before many rows go
          // in. The page stays as it is, and the browser lays the rows out as the content of a new element, which
          // takes it less time than rows that come into an old one, then and at every later change (Chrome, 10,000
          // rows: 4% of the whole operation). A move keeps the focus, an open dialog and a running animation; a
          // browser without `moveBefore` fills the container as it is. A custom element would be told that it left
          // the page, so it is not moved. Nor is it for a few rows: nobody sees what that would gain, and the lists
          // in the rows of a new list are short and many, and new themselves
          if (
            end - start > 99 &&
            container.isConnected &&
            container.firstChild === container.lastChild &&
            !customElements.get(container.localName)
          ) {
            container.parentNode!.moveBefore?.(container, container.nextSibling);
          }
          create(rows, items, start, end, before);
        } else {
          // Node by node from the first row that stays. A row that stands where the one after it is wanted is passed
          // over: it is the one that moves, when its turn comes, so a row that goes to another place is one move
          let at: ChildNode = kept.values().next().value!.el;
          for (let i = start; i < end; i++) {
            const item = items[i]!;
            const row = kept.get(keyOf(item, i));
            if (!row) {
              create(rows, items, i, i + 1, at);
              continue;
            }
            if (row.value !== item) update(row, item, i);
            if (row.el === at || row.el === at.nextSibling) at = row.el.nextSibling!;
            else put(row.el, at);
            kept.delete(row.key);
            rows.push(row);
          }
        }
      } finally {
        // When a row threw: the rows whose turn did not come go after the others, on the page as in the array
        for (const row of kept.values()) {
          put(row.el, before);
          rows.push(row);
        }
        for (const row of after) rows.push(row);
      }
    }

    if (ROW_INDEX && trackIndex) {
      rows.forEach((row, i) => {
        if (row.i !== i) update(row, row.value, i);
      });
    }
  };
};

/** @internal — Shows `make()`'s element, the list's `empty`, while there is no item; otherwise `show`, the list, as it is. */
export const __empty = <T>(
  anchor: ChildNode,
  make: () => Element,
  show: (items: readonly T[] | null | undefined) => void,
): ((items: readonly T[] | null | undefined) => void) => {
  let el: Element | undefined;
  return (items) => {
    if (items?.length) el?.remove();
    show(items);
    if (!items?.length) put((el ??= make()), anchor);
  };
};

/** @internal — The row that `node`, where an event happened, is in: what the listener on the list's container asks. */
export const __rowOf = <T>(rows: readonly Row<T>[], container: Node, node: Node | null): Row<T> | undefined => {
  let child: Node | null = null;
  while (node && node !== container) {
    child = node;
    node = node.parentNode;
  }
  return rows.find(({ el }) => el === child);
};

/**
 * @internal — A binding that compares a signal with its row's key (`selected() === item.id ? 'on' : ''`): one
 * subscription for the list, which writes the row that was selected and the one that is.
 */
export const __select = <T>(
  rows: readonly Row<T>[],
  signal: ReadonlySignal<unknown>,
  write: (el: Element, selected: boolean) => void,
): (() => void) => {
  let selected = signal();
  const show = (on: boolean): void => {
    const row = rows.find(({ key }) => key === selected);
    if (row) write(row.el, on);
  };
  return signal.subscribe((next) => {
    show(false);
    selected = next;
    show(true);
  }, true);
};
