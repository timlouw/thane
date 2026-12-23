/**
 * Keyed reconciler behaviour found while simplifying the reconciler, and pinned so that later changes keep it
 * until an approved fix changes it. The fake DOM is the one in keyed-reconciler-general.test.ts
 * (copied; that file is not shared).
 */
import { describe, expect, test } from 'bun:test';
import { createKeyedReconciler } from './dom-binding.js';
import { computed, effect, signal, untrack } from './signal.js';

let ops: string[] = [];

class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  constructor(
    public readonly name: string,
    public readonly isElement = true,
  ) {}

  get ownerDocument(): { createDocumentFragment: () => FakeNode } {
    return { createDocumentFragment: () => new FakeNode('#fragment', false) };
  }
  get parentElement(): FakeNode | null {
    return this.parentNode && this.parentNode.name !== '#fragment' ? this.parentNode : null;
  }
  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.childNodes;
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  get nextElementSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.childNodes;
    for (let i = siblings.indexOf(this) + 1; i < siblings.length; i++) if (siblings[i]!.isElement) return siblings[i]!;
    return null;
  }
  get previousElementSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.childNodes;
    for (let i = siblings.indexOf(this) - 1; i >= 0; i--) if (siblings[i]!.isElement) return siblings[i]!;
    return null;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get firstElementChild(): FakeNode | null {
    return this.childNodes.find((n) => n.isElement) ?? null;
  }
  set textContent(_value: string) {
    ops.push(`clear ${this.name}`);
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
  }
  appendChild(child: FakeNode): FakeNode {
    return this.insertBefore(child, null);
  }
  insertBefore(child: FakeNode, ref: FakeNode | null): FakeNode {
    if (this.name !== '#fragment') ops.push(`insert ${child.name} before ${ref ? ref.name : 'end'}`);
    if (child.parentNode) child.detach();
    child.parentNode = this;
    const at = ref ? this.childNodes.indexOf(ref) : -1;
    if (at === -1) this.childNodes.push(child);
    else this.childNodes.splice(at, 0, child);
    return child;
  }
  remove(): void {
    if (!this.parentNode) return;
    ops.push(`remove ${this.name}`);
    this.detach();
  }
  private detach(): void {
    const siblings = this.parentNode!.childNodes;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }
}

interface Row {
  id: string;
  v: number;
}

/**
 * A list container with optional static nodes before the rows and after the anchor, the way
 * compiled templates lay them out (`<ul><li>head</li>${repeat(…)}<li>tail</li></ul>`).
 */
const setup = (layout: { before?: FakeNode[]; after?: FakeNode[]; trackIndex?: boolean } = {}) => {
  const host = new FakeNode('host');
  const list = new FakeNode('list');
  const anchor = new FakeNode('anchor', false);
  host.appendChild(list);
  for (const n of layout.before ?? []) list.appendChild(n);
  list.appendChild(anchor);
  for (const n of layout.after ?? []) list.appendChild(n);

  const reconciler = createKeyedReconciler<Row>(
    list as unknown as ParentNode & Element,
    anchor as unknown as Element,
    (item, index, refNode) => {
      ops.push(`create ${item.id}@${index} at ${(refNode as unknown as FakeNode).name}`);
      const el = new FakeNode(item.id);
      list.insertBefore(el, refNode as unknown as FakeNode);
      return {
        el: el as unknown as Element,
        cleanups: [() => ops.push(`cleanup ${item.id}`)],
        value: item,
        update: (next: Row, i: number) => ops.push(`update ${next.id}@${i} v${next.v}`),
      };
    },
    'id',
    undefined,
    layout.trackIndex,
  );
  const order = () => list.childNodes.map((n) => n.name);
  const reconcile = (items: Row[]) => {
    ops = [];
    reconciler.reconcile(items);
    return ops;
  };
  return { list, anchor, reconciler, order, reconcile };
};

const rows = (...ids: string[]): Row[] => ids.map((id) => ({ id, v: 0 }));

describe('general path: the order walk starts at the first wanted row', () => {
  // Every row element is in the container: a row is one element, which nothing replaces with a
  // placeholder (THANE007). So the walk starts at the first row the new order wants, and a static
  // element before the rows is never moved.
  test('a static element before the rows stays first', () => {
    const { reconcile, order } = setup({ before: [new FakeNode('head')] });
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([c!, a!])).toEqual(['cleanup B', 'remove B', 'insert A before anchor']);
    expect(order()).toEqual(['head', 'C', 'A', 'anchor']);
  });
});

describe('a row that throws', () => {
  /** A list whose factory throws for the row `bad` */
  const failing = () => {
    const list = new FakeNode('list');
    new FakeNode('host').appendChild(list);
    const anchor = new FakeNode('anchor', false);
    list.appendChild(anchor);
    const reconciler = createKeyedReconciler<Row>(
      list as any,
      anchor as any,
      (item, _index, ref) => {
        if (item.id === 'bad') throw new Error('no user');
        const el = new FakeNode(item.id);
        list.insertBefore(el, ref as any);
        return { el: el as any, cleanups: [], value: item, update: () => {} };
      },
      'id',
    );
    return { reconcile: reconciler.reconcile, order: () => list.childNodes.map((n) => n.name) };
  };

  test('in an empty list: the rows before it are there, and the next write goes on from them', () => {
    const { reconcile, order } = failing();
    const [a, bad, c] = rows('A', 'bad', 'C');
    expect(() => reconcile([a!, bad!, c!])).toThrow('no user');
    expect(order()).toEqual(['A', 'anchor']);
    reconcile([a!, c!]);
    expect(order()).toEqual(['A', 'C', 'anchor']);
    expect(() => reconcile([bad!])).toThrow('no user');
    reconcile([]);
    expect(order()).toEqual(['anchor']);
  });

  test('among other rows: those created before it go again with the next write', () => {
    const { reconcile, order } = failing();
    const [a, b, bad, x] = rows('A', 'B', 'bad', 'X');
    reconcile([a!, b!]);
    expect(() => reconcile([x!, a!, bad!, b!])).toThrow('no user');
    reconcile([b!, a!]);
    expect(order()).toEqual(['B', 'A', 'anchor']);
    reconcile([]);
    expect(order()).toEqual(['anchor']);
  });
});

describe('two items with one key', () => {
  test('are an error in a development build, which names the key', () => {
    const { reconcile } = setup();
    expect(() => reconcile(rows('A', 'B', 'A'))).toThrow(
      '[thane] Two items of a repeat() have the key "A", the second at index 2.',
    );
    const { reconcile: later } = setup();
    later(rows('A', 'B'));
    expect(() => later(rows('A', 'B', 'B'))).toThrow('the key "B", the second at index 2');
    expect(() => later(rows('B', 'C', 'C', 'D'))).toThrow('the key "C", the second at index 2');
  });
});

describe('same-length reorder pass: rows after the third displaced row', () => {
  // Until it was fixed, the pass stopped updating after the third displaced row, and the move branch only
  // moves rows, so a row further on whose item changed (same key, new object) kept its old value
  //. The pass now updates every row whose item changed, before the moves.
  test('an item changed after the third displaced row is updated', () => {
    const { reconcile, order, reconciler } = setup();
    const [a, b, c, d, e] = rows('A', 'B', 'C', 'D', 'E');
    reconcile([a!, b!, c!, d!, e!]);
    const e2 = { id: 'E', v: 1 };
    expect(reconcile([c!, a!, b!, e2, d!])).toEqual(['update E@3 v1', 'insert C before A', 'insert D before anchor']);
    expect(order()).toEqual(['C', 'A', 'B', 'E', 'D', 'anchor']);
    expect(reconciler.get('E')!.value).toBe(e2);
  });

  test('every changed row is updated once, at its new index, in list order', () => {
    const { reconcile, order } = setup({ trackIndex: true });
    const [a, b, c, d, e, f] = rows('A', 'B', 'C', 'D', 'E', 'F');
    reconcile([a!, b!, c!, d!, e!, f!]);
    const d2 = { id: 'D', v: 1 };
    const f2 = { id: 'F', v: 2 };
    expect(reconcile([d2, c!, b!, a!, f2, e!])).toEqual([
      'update D@0 v1',
      'update F@4 v2',
      'insert D before A',
      'insert C before A',
      'insert A before E',
      'insert E before anchor',
      // index tracking: the rows at a new position that the pass did not update
      'update C@1 v0',
      'update B@2 v0',
      'update A@3 v0',
      'update E@5 v0',
    ]);
    expect(order()).toEqual(['D', 'C', 'B', 'A', 'F', 'E', 'anchor']);
  });

  test('rows updated before a missing key are not updated again by the general path', () => {
    const { reconcile, order } = setup();
    const [a, b, c, d, e] = rows('A', 'B', 'C', 'D', 'E');
    reconcile([a!, b!, c!, d!, e!]);
    const d2 = { id: 'D', v: 1 };
    expect(reconcile([c!, a!, b!, d2, ...rows('X')])).toEqual([
      // before the fix this update came from the general path, after 'remove E'
      'update D@3 v1',
      'cleanup E',
      'remove E',
      'create X@4 at anchor',
      'insert X before anchor',
      'insert C before A',
    ]);
    expect(order()).toEqual(['C', 'A', 'B', 'D', 'X', 'anchor']);
  });

  test('an item changed before the third displaced row is updated', () => {
    const { reconcile, order } = setup();
    const [a, b, c, d, e] = rows('A', 'B', 'C', 'D', 'E');
    reconcile([a!, b!, c!, d!, e!]);
    const a2 = { id: 'A', v: 1 };
    expect(reconcile([c!, a2, b!, e!, d!])).toEqual(['update A@1 v1', 'insert C before A', 'insert D before anchor']);
    expect(order()).toEqual(['C', 'A', 'B', 'E', 'D', 'anchor']);
  });
});

describe('one row removed: the remove-one fast path', () => {
  // A list one row shorter whose other rows keep their keys and order: the missing row is cleaned
  // up and removed, and with unchanged items nothing else happens (no key map, no moves, no updates).
  test('the first row removed', () => {
    const { reconcile, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([b!, c!])).toEqual(['cleanup A', 'remove A']);
    expect(order()).toEqual(['B', 'C', 'anchor']);
  });

  test('a middle row removed', () => {
    const { reconcile, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([a!, c!])).toEqual(['cleanup B', 'remove B']);
    expect(order()).toEqual(['A', 'C', 'anchor']);
  });

  test('the last row removed', () => {
    const { reconcile, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([a!, b!])).toEqual(['cleanup C', 'remove C']);
    expect(order()).toEqual(['A', 'B', 'anchor']);
  });

  test('the only other row kept: [A, B] → [B] and [A, B] → [A]', () => {
    const first = setup();
    const [a, b] = rows('A', 'B');
    first.reconcile([a!, b!]);
    expect(first.reconcile([b!])).toEqual(['cleanup A', 'remove A']);
    expect(first.order()).toEqual(['B', 'anchor']);

    const last = setup();
    last.reconcile([a!, b!]);
    expect(last.reconcile([a!])).toEqual(['cleanup B', 'remove B']);
    expect(last.order()).toEqual(['A', 'anchor']);
  });

  test('static nodes around the rows stay in place', () => {
    const { reconcile, order } = setup({ before: [new FakeNode('head')], after: [new FakeNode('tail')] });
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([a!, c!])).toEqual(['cleanup B', 'remove B']);
    expect(order()).toEqual(['head', 'A', 'C', 'anchor', 'tail']);
  });

  test('with index tracking, every row after the removed one is updated with its new index, in list order', () => {
    const { reconcile, order } = setup({ trackIndex: true });
    const [a, b, c, d] = rows('A', 'B', 'C', 'D');
    reconcile([a!, b!, c!, d!]);
    expect(reconcile([a!, c!, d!])).toEqual(['cleanup B', 'remove B', 'update C@1 v0', 'update D@2 v0']);
    expect(order()).toEqual(['A', 'C', 'D', 'anchor']);
  });

  test('the removed key is forgotten by get() once the key map is built', () => {
    const { reconcile, reconciler } = setup();
    const [a, b, c, d] = rows('A', 'B', 'C', 'D');
    reconcile([a!, b!, c!, d!]);
    for (const id of ['A', 'B', 'C', 'D', 'A']) reconciler.get(id); // the fifth lookup builds the map
    expect(reconcile([a!, b!, d!])).toEqual(['cleanup C', 'remove C']);
    expect(reconciler.get('C')).toBeUndefined();
    expect(reconciler.get('D')!.value).toBe(d);
  });

  // Until it was fixed, this path updated no kept row, so a kept row whose item changed (same key, new object)
  // kept its old item, and with index tracking the index update re-applied the old item. Kept
  // rows are now matched as in the in-place pass: a changed item is updated at its new index, before
  // the removal.
  test('kept rows whose item changed are updated at their new index', () => {
    const { reconcile, reconciler, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    const a2 = { id: 'A', v: 1 };
    const c2 = { id: 'C', v: 2 };
    expect(reconcile([a2, c2])).toEqual(['update A@0 v1', 'update C@1 v2', 'cleanup B', 'remove B']);
    expect(order()).toEqual(['A', 'C', 'anchor']);
    expect(reconciler.get('A')!.value).toBe(a2);
    expect(reconciler.get('C')!.value).toBe(c2);
  });

  test('with index tracking, a changed row is updated once, with its new item and index', () => {
    const { reconcile, reconciler, order } = setup({ trackIndex: true });
    const [a, b, c, d] = rows('A', 'B', 'C', 'D');
    reconcile([a!, b!, c!, d!]);
    const c2 = { id: 'C', v: 1 };
    expect(reconcile([a!, c2, d!])).toEqual([
      'update C@1 v1',
      'cleanup B',
      'remove B',
      // index tracking: the row at a new position that was not updated above
      'update D@2 v0',
    ]);
    expect(order()).toEqual(['A', 'C', 'D', 'anchor']);
    expect(reconciler.get('C')!.value).toBe(c2);
  });

  test('a changed row before the removed one is updated once, at its unchanged index', () => {
    const { reconcile, order } = setup({ trackIndex: true });
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([{ id: 'A', v: 1 }, b!])).toEqual(['update A@0 v1', 'cleanup C', 'remove C']);
    expect(order()).toEqual(['A', 'B', 'anchor']);
  });

  test('a row updated before the general path takes over is not updated again', () => {
    const { reconcile, order, reconciler } = setup({ trackIndex: true });
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    const b2 = { id: 'B', v: 1 };
    expect(reconcile([b2, ...rows('X')])).toEqual([
      // matched one position down before X shows that more than one row changed
      'update B@0 v1',
      'cleanup A',
      'remove A',
      'cleanup C',
      'remove C',
      'create X@1 at anchor',
      'insert X before anchor',
    ]);
    expect(order()).toEqual(['B', 'X', 'anchor']);
    expect(reconciler.get('B')!.value).toBe(b2);
  });
});

describe('one row fewer, but not one row removed', () => {
  // Until it was fixed, the remove-one fast path removed the first row whose key differed and returned without
  // checking the rows after it. Every shape below is a list one row shorter whose remaining keys do not
  // match the old rows after the removed one; the fast path now sees that and the general path runs.
  test('[A, B] → [G] removes both rows and creates G', () => {
    const { reconcile, order } = setup();
    reconcile(rows('A', 'B'));
    expect(reconcile(rows('G'))).toEqual([
      'cleanup A',
      'remove A',
      'cleanup B',
      'remove B',
      'create G@0 at anchor',
      'insert G before anchor',
    ]);
    expect(order()).toEqual(['G', 'anchor']);
    // the removed rows' cleanups ran once: clearing the list runs only G's
    expect(reconcile([])).toEqual(['cleanup G', 'remove anchor', 'clear list', 'insert anchor before end']);
  });

  test('[A, B, C] → [B, X] removes A and C and creates X', () => {
    const { reconcile, order, reconciler } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([b!, ...rows('X')])).toEqual([
      'cleanup A',
      'remove A',
      'cleanup C',
      'remove C',
      'create X@1 at anchor',
      'insert X before anchor',
    ]);
    expect(order()).toEqual(['B', 'X', 'anchor']);
    expect(reconciler.get('A')).toBeUndefined();
    expect(reconciler.get('C')).toBeUndefined();
    expect(reconcile([])).toEqual([
      'cleanup B',
      'cleanup X',
      'remove anchor',
      'clear list',
      'insert anchor before end',
    ]);
  });

  test('[A, B, C] → [A, X] removes B and C and creates X', () => {
    const { reconcile, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([a!, ...rows('X')])).toEqual([
      'cleanup B',
      'remove B',
      'cleanup C',
      'remove C',
      'create X@1 at anchor',
      'insert X before anchor',
    ]);
    expect(order()).toEqual(['A', 'X', 'anchor']);
  });

  test('[A, B, C] → [C, B] removes A and puts B after C', () => {
    const { reconcile, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([c!, b!])).toEqual(['cleanup A', 'remove A', 'insert B before anchor']);
    expect(order()).toEqual(['C', 'B', 'anchor']);
  });

  test('with index tracking, a kept row at a new position is updated with its index', () => {
    const { reconcile, order } = setup({ trackIndex: true });
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([b!, ...rows('X')])).toEqual([
      'cleanup A',
      'remove A',
      'cleanup C',
      'remove C',
      'create X@1 at anchor',
      'insert X before anchor',
      'update B@0 v0',
    ]);
    expect(order()).toEqual(['B', 'X', 'anchor']);
  });
});

describe('a list from a computed, whose rows write their signal as they are updated', () => {
  // A compiled row with a `when()` in it keeps its item in a signal, and its update writes that signal. The list
  // is told by a computed, and an effect writes what that computed reads when the loaded list changes
  test('a row fewer while an effect writes what the list reads: one update after the other', async () => {
    const host = new FakeNode('host');
    const list = new FakeNode('list');
    const anchor = new FakeNode('anchor', false);
    host.appendChild(list);
    list.appendChild(anchor);
    const log: string[] = [];
    const reconciler = createKeyedReconciler<Row>(
      list as unknown as ParentNode & Element,
      anchor as unknown as Element,
      (item, _index, refNode) => {
        const el = new FakeNode(item.id);
        list.insertBefore(el, refNode as unknown as FakeNode);
        const row = signal(item);
        row.subscribe((next) => log.push(`${next.id} v${next.v}`), true);
        return { el: el as unknown as Element, cleanups: [], value: item, update: (next: Row) => void row(next) };
      },
      'id',
    );

    const loaded = signal(rows('A', 'B', 'C'));
    const settled = signal(0);
    // New objects on every run, as a list worked out from what was loaded and what is being saved
    const shown = computed(() => loaded().map((row) => ({ ...row, v: settled() })));
    effect(() => {
      loaded();
      untrack(() => settled(settled() + 1));
    });
    reconciler.reconcile(shown());
    shown.subscribe((items) => {
      log.push(`list of ${items.length}`);
      reconciler.reconcile(items);
      log.push('list done');
    }, true);

    const errors: unknown[] = [];
    const original = globalThis.queueMicrotask;
    globalThis.queueMicrotask = (cb: () => void) => {
      try {
        cb();
      } catch (error) {
        errors.push(error);
      }
    };
    try {
      loaded(loaded().slice(0, 2));
    } finally {
      globalThis.queueMicrotask = original;
    }

    expect(errors).toEqual([]);
    expect(list.childNodes.map((n) => n.name)).toEqual(['A', 'B', 'anchor']);
    // The effect's write is a second update of the list, which starts when the first has ended
    expect(log.filter((entry) => entry.startsWith('list'))).toEqual([
      'list of 2',
      'list done',
      'list of 2',
      'list done',
    ]);
    // Each row ends on the item of the second update
    expect(log.findLast((entry) => entry.startsWith('A'))).toBe('A v2');
    expect(log.findLast((entry) => entry.startsWith('B'))).toBe('B v2');
  });
});
