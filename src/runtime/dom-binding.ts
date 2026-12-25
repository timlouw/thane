/**
 * DOM Binding utilities — conditional rendering and repeat directives.
 */

import type { Signal } from './types.js';

/** Defined by a production build: false when no list of the app asks for its rows' positions. */
declare const __THANE_ROW_INDEX__: boolean | undefined;
/** Defined by a production build: false when every list of the app keys its rows by a property's name. */
declare const __THANE_KEY_FUNCTIONS__: boolean | undefined;
/** False in a production build, which leaves the development checks out. */
declare const __THANE_DEV__: boolean | undefined;

// The keyed reconciler's build constants. The bundler inlines each, and the code a false one guards is left out.
/** Whether a list may ask for its rows' positions; the reconciler's code for that is left out otherwise. */
const ROW_INDEX = typeof __THANE_ROW_INDEX__ === 'undefined' || __THANE_ROW_INDEX__;
/** Whether a list may key its rows by a function (the index, without a key); otherwise every key is a name. */
const KEY_FUNCTIONS = typeof __THANE_KEY_FUNCTIONS__ === 'undefined' || __THANE_KEY_FUNCTIONS__;

/** Lazy template element for HTML parsing. */
let tempEl: HTMLTemplateElement | null = null;

/**
 * @internal — Core conditional binding: one branch of a `when()`. The content sits between two comment
 * anchors, with any number of root nodes; whatever is between them when the binding starts is
 * the pre-rendered content. `initNested` receives the content's first node.
 */
const bindConditional = (
  start: Node,
  end: Node,
  template: string,
  initNested: (first: Node) => (() => void)[],
  signals: Signal<any>[],
  evalCondition: () => unknown,
): (() => void) => {
  let showing = start.nextSibling !== end;
  let cleanups: (() => void)[] = showing ? initNested(start.nextSibling!) : [];

  const update = () => {
    if (evalCondition()) {
      if (showing) return;
      showing = true;
      const tpl = (tempEl ??= document.createElement('template'));
      tpl.innerHTML = template;
      end.parentNode!.insertBefore(tpl.content, end);
      cleanups = initNested(start.nextSibling!);
    } else if (showing) {
      showing = false;
      // Everything between the anchors goes: the content, and rows, nested branches and child
      // hosts that ended up at its top level
      for (let n = start.nextSibling; n !== end; n = start.nextSibling) (n as ChildNode).remove();
      // Dispose nested subscriptions so hidden effects don't
      // fire against detached DOM. Re-initialized on next show().
      for (let i = 0; i < cleanups.length; i++) cleanups[i]!();
      cleanups = [];
    }
  };

  const unsubscribes = signals.map((s) => s.subscribe(update, true));
  update();

  return () => {
    for (let i = 0; i < unsubscribes.length; i++) unsubscribes[i]!();
    for (let i = 0; i < cleanups.length; i++) cleanups[i]!();
    cleanups = [];
  };
};

/** @internal — A `when()` branch whose condition is one signal's value: shown while the signal is truthy. */
export const __bindIf = (
  start: Node,
  end: Node,
  signal: Signal<any>,
  template: string,
  initNested: (first: Node) => (() => void)[],
): (() => void) => bindConditional(start, end, template, initNested, [signal], signal);

/** @internal — A `when()` branch whose condition is an expression: `evalExpr` is read again when one of `signals` changes. */
export const __bindIfExpr = (
  start: Node,
  end: Node,
  signals: Signal<any>[],
  evalExpr: () => boolean,
  template: string,
  initNested: (first: Node) => (() => void)[],
): (() => void) => bindConditional(start, end, template, initNested, signals, evalExpr);

// ─────────────────────────────────────────────────────────────
//  Keyed Reconciler
// ─────────────────────────────────────────────────────────────

/** Managed item in a repeat directive. */
interface ManagedItem<T> {
  el: Element;
  cleanups: (() => void)[];
  /** Direct update function used when available */
  update?: ((newValue: T, index: number) => void) | undefined;
  /** Cached value for direct update path (no signal) */
  value?: T | undefined;
  /** Cached key — avoids re-calling keyFn on old items */
  key?: string | number | undefined;
  /** The row's position; stored only for lists whose bindings read the index */
  i?: number | undefined;
}

/** Key function for tracking items in repeat. */
type KeyFn<T> = (item: T, index: number) => string | number;

/** Creates the rows of `items[i..end]` in whole batches; returns the index of the first row left. */
export interface BatchRows<T> {
  (
    items: T[],
    i: number,
    end: number,
    put: (managed: ManagedItem<T>, item: T, index: number) => void,
    container: Node,
    anchor: Node,
  ): number;
  /** The update function shared by every row, if any */
  u?: ((managed: ManagedItem<T>, item: T, index: number) => void) | undefined;
}

/**
 * @internal — How a list creates rows in batches: `size` rows are cloned from one fragment (built
 * once from `row`) and bound one by one with `bind`, then inserted together. Compiled code passes
 * it only for lists whose rows need no cleanups, so other apps do not bundle it; the reconciler
 * creates the remainder of a batch, and lists shorter than one batch, with the single-row factory.
 * `update` is one update function shared by every row, given the managed record (which carries
 * the row's guard state) and the new item; rows bound this way have no per-row update closure.
 */
export const __batchRows = <T>(
  size: number,
  row: Node,
  bind: (el: Element, item: T, index: number) => ManagedItem<T>,
  update?: (managed: ManagedItem<T>, item: T, index: number) => void,
): BatchRows<T> => {
  let fragment: Node | undefined;
  const rows: BatchRows<T> = (items, i, end, put, container, anchor) => {
    // Whole batches: one clone and one insert per `size` rows instead of one of each per row.
    while (end - i >= size) {
      if (!fragment) {
        fragment = row.ownerDocument!.createDocumentFragment();
        for (let k = size; k--;) fragment.appendChild(row.cloneNode(true));
      }
      const clone = fragment.cloneNode(true) as ParentNode & Node;
      // The clone holds exactly `size` rows
      for (let el = clone.firstElementChild; el; el = el.nextElementSibling, i++) {
        const item = items[i]!;
        put(bind(el, item, i), item, i);
      }
      container.insertBefore(clone, anchor);
    }
    return i;
  };
  rows.u = update;
  return rows;
};

/**
 * @internal — Writes the attribute a binding gives. `null` and `undefined` leave it out, so
 * `aria-current=${selected() ? 'page' : undefined}` has the attribute or has not; anything else is written as text,
 * `true` and `false` as those words (what `aria-pressed` and `draggable` take).
 */
export const __at = (el: Element, name: string, value: unknown): void =>
  value == null ? el.removeAttribute(name) : el.setAttribute(name, value as string);

/**
 * @internal — Writes the value of a `<select>` whose options come from a binding. A select can only show an option
 * it has, and takes its first one when the chosen one is not there or goes: so the value is written again when
 * the options have changed, before the page is painted.
 */
export const __sv = (select: HTMLSelectElement & { __v?: string }, value: unknown): void => {
  if (select.__v === undefined) {
    new MutationObserver(() => (select.value = select.__v!)).observe(select, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: ['value'],
    });
  }
  select.value = select.__v = `${value ?? ''}`;
};

/** @internal — The cleanups of every row that has none (the rows of lists passed __batchRows): one shared empty array. */
export const __nc: (() => void)[] = [];

// ─────────────────────────────────────────────────────────────
//  createKeyedReconciler — keyed-only, direct-update mode
// ─────────────────────────────────────────────────────────────

/**
 * Development builds: a key that two items have is an error, for neither row would be known from the other. It stands
 * here, not in the reconciler: the bundler leaves out a module's function that nothing calls, and keeps a function's.
 */
const refuseSharedKeys = <T>(items: T[], keyFn: KeyFn<T>): void => {
  const seen = new Set<string | number>();
  for (let i = 0; i < items.length; i++) {
    const key = keyFn(items[i]!, i);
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
  }
};

/**
 * @internal — The rows of a `repeat()`: `reconcile(items)` adds, removes, moves and updates the rows before
 * `anchor` in `container` so that they are the items, each row found again by its key (a property's name, a
 * function, or the index when the list has none). `createRow` makes one row, and `batch` many at once.
 */
export function createKeyedReconciler<T>(
  container: ParentNode & Element,
  anchor: ChildNode,
  createItemFn: (item: T, index: number, refNode: Node) => ManagedItem<T>,
  keyFnOrProp: KeyFn<T> | string,
  batch?: BatchRows<T>,
  trackIndex?: boolean,
) {
  // Resolve key accessor once: a property's name → read from each item, a function → use as-is. Every key is a
  // name in a build whose lists all key by one (KEY_FUNCTIONS)
  const keyFn: KeyFn<T> =
    !KEY_FUNCTIONS || typeof keyFnOrProp === 'string'
      ? (item: T) => (item as any)[keyFnOrProp as string] as string | number
      : keyFnOrProp;

  // Rows either carry their own update closure or share the one in `batch.u`.
  const sharedUpdate = batch?.u;
  const updateRow = (managed: ManagedItem<T>, item: T, index: number) => {
    managed.value = item;
    if (ROW_INDEX && trackIndex) managed.i = index;
    if (sharedUpdate) sharedUpdate(managed, item, index);
    else managed.update!(item, index);
  };

  // A list whose bindings read the index (trackIndex) refreshes every row that sits at a new
  // position after a removal or a reorder; the row's guards skip the writes that did not
  // change. Other lists never store a position.
  const syncIndexes = ROW_INDEX
    ? () => {
        for (let i = 0, len = managedItems.length; i < len; i++) {
          const managed = managedItems[i]!;
          if (managed.i !== i) updateRow(managed, managed.value as T, i);
        }
      }
    : undefined;

  const managedItems: ManagedItem<T>[] = [];
  /** The list's rows are these from now on. They go into the one array, as a variable that is given another is slower to read */
  const setRows = (rows: ManagedItem<T>[]): void => {
    managedItems.length = rows.length;
    for (let i = 0; i < rows.length; i++) managedItems[i] = rows[i]!;
  };
  // Rows are found by key through a Map that is built the first time an operation needs
  // many lookups and kept in step from then on. Creating rows never pays for it, and the
  // first few lookups (a selection, a swap) scan the rows instead of building it.
  let keyMap: Map<string | number, ManagedItem<T>> | null = null;
  const keys = (): Map<string | number, ManagedItem<T>> => {
    if (keyMap === null) {
      keyMap = new Map();
      for (let i = 0, len = managedItems.length; i < len; i++) keyMap.set(managedItems[i]!.key!, managedItems[i]!);
    }
    return keyMap;
  };
  let scans = 0;
  /** The row for a key; exposed as `get` so compiled code can update the rows it knows changed. */
  const find = (key: string | number): ManagedItem<T> | undefined => {
    if (keyMap !== null) return keyMap.get(key);
    if (++scans > 4) return keys().get(key);
    for (let i = 0, len = managedItems.length; i < len; i++) {
      if (managedItems[i]!.key === key) return managedItems[i];
    }
    return undefined;
  };

  const adopt = (managed: ManagedItem<T>, key: string | number, i: number): ManagedItem<T> => {
    managed.key = key;
    if (ROW_INDEX && trackIndex) managed.i = i;
    if (keyMap !== null) keyMap.set(key, managed);
    return managed;
  };

  const runCleanups = (managed: ManagedItem<T>) => {
    const cleanups = managed.cleanups;
    for (let i = 0, len = cleanups.length; i < len; i++) cleanups[i]!();
  };

  const removeItem = (managed: ManagedItem<T>) => {
    runCleanups(managed);
    managed.el.remove();
  };

  const clearAll = () => {
    const len = managedItems.length;
    if (len === 0) return;
    // Run cleanups (subscriptions, nested reconcilers) before clearing DOM
    for (let i = 0; i < len; i++) runCleanups(managedItems[i]!);
    const anchorParent = anchor.parentNode;
    if (anchorParent) {
      // Empty the container only when it holds nothing but the rows and the anchor. The rows are the nodes just
      // before the anchor, so that is when its first node is the first row and its last node the anchor. Counting
      // `childNodes` says the same, and has the browser build a list of the children that it then keeps up to date
      if (container.firstChild === managedItems[0]!.el && container.lastChild === anchor) {
        anchor.remove();
        (container as HTMLElement).textContent = '';
        container.appendChild(anchor);
      } else {
        for (let i = 0; i < len; i++) managedItems[i]!.el.remove();
      }
    }
    managedItems.length = 0;
    keyMap = null;
  };

  /**
   * Create rows for `items[from..]` and insert them before the anchor. The container stays in the document: taken
   * out while its rows go in, a list whose container holds a field, or is an open dialog, lost the focus or closed.
   * Each row is the list's as soon as it is in, so when a later one throws the next write finds those before it.
   */
  const bulkCreate = (items: T[], from = 0) => {
    if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) refuseSharedKeys(items, keyFn);
    const end = items.length;
    // A container on the page that holds nothing but the list is moved onto its own place first. The page stays as it
    // is, and the browser lays the rows out as the content of a new element, which takes it less time than rows that
    // come into an old one, then and at every later change (Chrome, 10,000 rows: 4% of the whole operation). A move
    // keeps the focus, an open dialog and a running animation; a browser without `moveBefore` fills the container as
    // it is. A custom element would be told that it left the page, so it is not moved. Nor is a short list: nobody sees
    // what it would gain, and the lists in the rows of a new list are short and many, and new themselves
    if (
      end > 99 &&
      container.isConnected &&
      container.firstChild === container.lastChild &&
      !customElements.get(container.localName)
    ) {
      container.parentNode!.moveBefore?.(container, container.nextSibling);
    }
    let write = managedItems.length;
    managedItems.length += end - from;
    const put = (managed: ManagedItem<T>, item: T, i: number) =>
      void (managedItems[write++] = adopt(managed, keyFn(item, i), i));
    try {
      // Whole batches first (a list compiled with __batchRows), then single rows
      let i = batch ? batch(items, from, end, put, container, anchor) : from;
      for (; i < end; i++) put(createItemFn(items[i]!, i, anchor), items[i]!, i);
    } finally {
      // When a row throws, the list is the rows that are in: not those of a batch that did not go in with it
      while (write && !managedItems[write - 1]!.el.parentElement) write--;
      managedItems.length = write;
    }
  };

  // Rows are single elements side by side, followed by the list's anchor (a comment). The walk goes
  // node by node from the first row on the page, so it ends at the anchor, and a row placed after the
  // last one goes before it. A row that stands where the one after it is wanted is passed over: it is
  // the one that moves, when its turn comes. So a row that goes to another place is one move, up or down
  const applyOrder = (next: ManagedItem<T>[], currentEl: ChildNode | null) => {
    const len = next.length;
    for (let i = 0; i < len; i++) {
      const wanted = next[i]!.el;
      if (wanted === currentEl || wanted === currentEl?.nextSibling) currentEl = wanted.nextSibling;
      else container.insertBefore(wanted, currentEl);
    }
    setRows(next);
    if (ROW_INDEX && trackIndex) syncIndexes!();
  };

  /**
   * Match rows in place, from `from` up to `to`: the new item at i against the row `offset` places
   * further. An identical item needs nothing, one with the row's key is updated at i. Returns the
   * first index whose key differs, or `to`.
   */
  const matchInPlace = (newItems: T[], from: number, to: number, offset: number): number => {
    for (let i = from; i < to; i++) {
      const managed = managedItems[i + offset]!;
      const newItem = newItems[i]!;
      if (managed.value === newItem) continue;
      if (keyFn(newItem, i) !== managed.key) return i;
      updateRow(managed, newItem, i);
    }
    return to;
  };

  const reconcile = (newItems: T[]) => {
    const newLength = newItems?.length ?? 0;
    const oldLength = managedItems.length;

    if (newLength === 0) {
      clearAll();
      return;
    }
    if (oldLength === 0) {
      bulkCreate(newItems);
      return;
    }

    // Fast path: pure append — every existing row keeps its key and position and the new
    // items follow. Without this, appending walks the general path below: a Set of every
    // key, a Map lookup per item and a full reorder pass, to do a run of inserts at the end.
    // Its loops are written out: through `matchInPlace` an append of 1,000 rows took 5% more script time.
    if (newLength > oldLength) {
      let isAppend = true;
      for (let i = 0; i < oldLength; i++) {
        if (keyFn(newItems[i]!, i) !== managedItems[i]!.key) {
          isAppend = false;
          break;
        }
      }
      if (isAppend) {
        for (let i = 0; i < oldLength; i++) {
          const managed = managedItems[i]!;
          const newItem = newItems[i]!;
          if (managed.value !== newItem) updateRow(managed, newItem, i);
        }
        bulkCreate(newItems, oldLength);
        return;
      }
    }

    // Fast path: single item removed — find missing old key by linear scan. As in the in-place
    // pass below, an identical item needs nothing and a changed one is updated at its new index.
    if (oldLength === newLength + 1) {
      const removedIdx = matchInPlace(newItems, 0, newLength, 0);
      // Every later key must be the next old row's, or this is not one row removed
      if (matchInPlace(newItems, removedIdx, newLength, 1) === newLength) {
        const removedManaged = managedItems[removedIdx]!;
        removeItem(removedManaged);
        if (keyMap !== null) keyMap.delete(removedManaged.key!);
        managedItems.splice(removedIdx, 1);
        if (ROW_INDEX && trackIndex) syncIndexes!();
        return;
      }
    }

    if (oldLength === newLength) {
      // Identity-first pass. When keys and order are unchanged, which is every immutable
      // update pattern (`rows.map(...)`, replacing some items in a copied array), each row is
      // matched by position: an identical item needs nothing, an item whose key matches the
      // row at that index is updated in place. Neither derives a key for unchanged rows nor
      // touches the key map. The first position whose key differs means something moved,
      // and the keyed paths below take over from the start (rows already updated here are
      // skipped there because their value now matches).
      if (matchInPlace(newItems, 0, newLength, 0) === newLength) return;

      // Otherwise one lookup for each item that is not where it was: two rows that changed places, a list that has
      // no row of the old one, or the general case below, which skips the rows that are updated here
      let created = 0;
      let mismatchCount = 0,
        mismatch1 = -1,
        mismatch2 = -1;
      // The rows that are wanted at the first two places that have another
      let row1: ManagedItem<T> | undefined, row2: ManagedItem<T> | undefined;

      for (let i = 0; i < newLength; i++) {
        const newItem = newItems[i]!;
        const managed = managedItems[i]!;
        // An identical item at the same index is the same row in the same place: no key to
        // derive and no lookup. A swap of two rows in a long list then costs two lookups.
        if (managed.value === newItem) continue;
        const existing = find(keyFn(newItem, i));
        if (!existing) {
          created++;
          continue;
        }
        if (existing.value !== newItem) updateRow(existing, newItem, i);
        if (managed !== existing) {
          if (++mismatchCount === 1) {
            mismatch1 = i;
            row1 = existing;
          } else if (mismatchCount === 2) {
            mismatch2 = i;
            row2 = existing;
          }
        }
      }

      if (created === newLength) {
        clearAll();
        bulkCreate(newItems);
        return;
      }

      if (created === 0 && mismatchCount === 2) {
        const m1 = managedItems[mismatch1]!,
          m2 = managedItems[mismatch2]!;
        if (row1 === m2 && row2 === m1) {
          const el1 = m1.el,
            el2 = m2.el;
          const next1 = el1.nextSibling,
            next2 = el2.nextSibling;
          if (next1 === el2) container.insertBefore(el2, el1);
          else if (next2 === el1) container.insertBefore(el1, el2);
          else {
            container.insertBefore(el2, next1);
            container.insertBefore(el1, next2);
          }
          managedItems[mismatch1] = m2;
          managedItems[mismatch2] = m1;
          if (ROW_INDEX && trackIndex) syncIndexes!();
          return;
        }
      }
    }

    // General keyed reconciliation
    if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) refuseSharedKeys(newItems, keyFn);
    const retainedKeys = new Set<string | number>();
    for (let i = 0; i < newLength; i++) retainedKeys.add(keyFn(newItems[i]!, i));

    // One row for each key: a second one with the same key (two items had it) goes, or nothing would find it again
    const kept: ManagedItem<T>[] = [];
    for (let i = 0; i < oldLength; i++) {
      const managed = managedItems[i]!;
      if (retainedKeys.delete(managed.key!)) kept.push(managed);
      else removeItem(managed);
    }
    setRows(kept);
    keyMap = null;

    const newManagedItems: ManagedItem<T>[] = [];
    // The first row on the page: one that was kept, or a new one that went before it
    let first = kept[0]?.el as Element;
    for (let i = 0; i < newLength; i++) {
      const newItem = newItems[i]!;
      const key = keyFn(newItem, i);
      const existing = keys().get(key);
      if (existing) {
        if (existing.value !== newItem) updateRow(existing, newItem, i);
        newManagedItems.push(existing);
      } else {
        const created = adopt(createItemFn(newItem, i, i < kept.length ? kept[i]!.el : anchor), key, i);
        newManagedItems.push(created);
        // The list's from here on, should a later row throw; applyOrder puts it where it belongs
        managedItems.push(created);
        if (i === 0) first = created.el;
      }
    }

    // Every row element is in the container: a row is one element, which nothing replaces (THANE007)
    applyOrder(newManagedItems, first);
  };

  return { reconcile, clearAll, get: find };
}
