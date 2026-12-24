/**
 * Characterisation of the keyed reconciler's general path.
 *
 * The general path runs when a reconcile is neither an append, a single removal, an in-place
 * update, a pure reorder nor a complete same-length replacement. These tests pin the final DOM
 * order and the exact sequence of DOM operations, cleanups, creations and updates, with static
 * nodes around the rows. Unlike keyed-reconciler.test.ts, the fake DOM here distinguishes element
 * from non-element nodes, so `nextElementSibling` / `previousElementSibling` / `firstElementChild`
 * skip comments and text as a browser does. The list's anchor is a comment, as in compiled code.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createKeyedReconciler } from './dom-binding.js';

let ops: string[] = [];

class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  isConnected = false;
  constructor(
    public readonly name: string,
    public readonly isElement = true,
  ) {}

  get localName(): string {
    return this.name;
  }
  moveBefore(child: FakeNode, ref: FakeNode | null): void {
    ops.push(`move ${child.name} before ${ref ? ref.name : 'end'}`);
  }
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

describe('general path: a new first row', () => {
  test('growth with a new first key', () => {
    const { reconcile, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([...rows('X'), a!, b!, c!])).toEqual([
      'create X@0 at A',
      'insert X before A',
      // X was inserted before A, so the order walk starts at X and moves nothing
    ]);
    expect(order()).toEqual(['X', 'A', 'B', 'C', 'anchor']);
  });

  test('same length, first row replaced by a new key (the last key still exists)', () => {
    const { reconcile, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([...rows('X'), b!, c!])).toEqual([
      'cleanup A',
      'remove A',
      'create X@0 at B',
      'insert X before B',
    ]);
    expect(order()).toEqual(['X', 'B', 'C', 'anchor']);
  });
});

describe('an empty list on the page that gets a hundred rows', () => {
  const custom = new Set<string>();
  const onPage = (layout: Parameters<typeof setup>[0] = {}) => {
    const made = setup(layout);
    made.list.isConnected = true;
    return made;
  };
  beforeAll(() => void ((globalThis as any).customElements = { get: (name: string) => custom.has(name) || undefined }));
  afterAll(() => void delete (globalThis as any).customElements);
  const names = Array.from({ length: 100 }, (_, i) => `R${i}`);
  const hundred = rows(...names);
  const fill = names.flatMap((name, i) => [`create ${name}@${i} at anchor`, `insert ${name} before anchor`]);

  test('its container is moved onto its own place before the rows go in, each time the list fills', () => {
    const { reconcile, order } = onPage();
    expect(reconcile(hundred)).toEqual(['move list before end', ...fill]);
    // an append goes in as it is
    expect(reconcile([...hundred, ...rows('X')])).toEqual(['create X@100 at anchor', 'insert X before anchor']);
    reconcile([]);
    expect(reconcile(hundred)).toEqual(['move list before end', ...fill]);
    expect(order()).toEqual([...names, 'anchor']);
  });

  test('a list of fewer rows goes in as it is', () => {
    expect(onPage().reconcile(hundred.slice(1))).not.toContain('move list before end');
  });

  test('a container with other content, one that is not on the page and a custom element stay as they are', () => {
    expect(onPage({ before: [new FakeNode('head')] }).reconcile(hundred)).toEqual(fill);
    expect(onPage({ after: [new FakeNode('tail')] }).reconcile(hundred)).toEqual(fill);
    expect(setup().reconcile(hundred)).toEqual(fill);
    custom.add('list');
    expect(onPage().reconcile(hundred)).toEqual(fill);
    custom.delete('list');
  });

  test('a browser without moveBefore fills the container as it is', () => {
    const { list, reconcile } = onPage();
    (list.parentNode as any).moveBefore = undefined;
    expect(reconcile(hundred)).toEqual(fill);
  });
});

describe('general path: the rows stay before the anchor', () => {
  test('the last row moved to the front while a row goes: the rest follow it, before the anchor', () => {
    const { reconcile, order } = setup({ after: [new FakeNode('tail')] });
    const [a, b, c, d] = rows('A', 'B', 'C', 'D');
    reconcile([a!, b!, c!]);
    expect(reconcile([c!, a!])).toEqual(['cleanup B', 'remove B', 'insert A before anchor']);
    expect(order()).toEqual(['C', 'A', 'anchor', 'tail']);
    // an append then goes after the last row, as it goes before the anchor
    reconcile([c!, a!, d!]);
    expect(order()).toEqual(['C', 'A', 'D', 'anchor', 'tail']);
  });
});

describe('general path: the first row moves', () => {
  test('same length with one key replaced: the reorder pass updates first, then removals, creations, moves', () => {
    const { reconcile, order } = setup();
    const [a, b, c, d] = rows('A', 'B', 'C', 'D');
    reconcile([a!, b!, c!, d!]);
    const b2 = { id: 'B', v: 1 };
    expect(reconcile([b2, a!, ...rows('X'), c!])).toEqual([
      // updated by the same-length reorder pass before it meets the missing key, and not again
      'update B@0 v1',
      'cleanup D',
      'remove D',
      // a new row is created before the kept row at its index, not before its final neighbour
      'create X@2 at C',
      'insert X before C',
      'insert A before X',
    ]);
    expect(order()).toEqual(['B', 'A', 'X', 'C', 'anchor']);
  });

  test('growth where the old first row ends up last', () => {
    const { reconcile, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(reconcile([b!, c!, ...rows('Y'), a!])).toEqual([
      'create Y@2 at C',
      'insert Y before C',
      // the order walk starts at A, where B is wanted next: A is passed over and moved last, not B and C before it
      'insert Y before anchor',
      'insert A before anchor',
    ]);
    expect(order()).toEqual(['B', 'C', 'Y', 'A', 'anchor']);
  });

  test('with index tracking, every row at a new position is updated after the moves, in list order', () => {
    const { reconcile, order } = setup({ trackIndex: true });
    const [a, b, c, d] = rows('A', 'B', 'C', 'D');
    reconcile([a!, b!, c!, d!]);
    const log = reconcile([c!, ...rows('X'), a!]);
    expect(log).toEqual([
      'cleanup B',
      'remove B',
      'cleanup D',
      'remove D',
      'create X@1 at C',
      'insert X before C',
      'insert C before A',
      'insert A before anchor',
      'update C@0 v0',
      'update A@2 v0',
    ]);
    expect(order()).toEqual(['C', 'X', 'A', 'anchor']);
  });
});

describe('general path: all new rows, different length', () => {
  test('every old row is cleaned up and removed, then the new rows are created before the anchor', () => {
    const { reconcile, order } = setup();
    reconcile(rows('A', 'B'));
    expect(reconcile(rows('X', 'Y', 'Z'))).toEqual([
      'cleanup A',
      'remove A',
      'cleanup B',
      'remove B',
      'create X@0 at anchor',
      'insert X before anchor',
      'create Y@1 at anchor',
      'insert Y before anchor',
      'create Z@2 at anchor',
      'insert Z before anchor',
    ]);
    expect(order()).toEqual(['X', 'Y', 'Z', 'anchor']);
  });

  test('shrinking to all new rows works the same way', () => {
    const { reconcile, order } = setup();
    reconcile(rows('A', 'B', 'C'));
    expect(reconcile(rows('X'))).toEqual([
      'cleanup A',
      'remove A',
      'cleanup B',
      'remove B',
      'cleanup C',
      'remove C',
      'create X@0 at anchor',
      'insert X before anchor',
    ]);
    expect(order()).toEqual(['X', 'anchor']);
  });

  test('same length, all new: the complete-replacement path clears the container instead', () => {
    const { reconcile, order } = setup();
    reconcile(rows('A', 'B'));
    expect(reconcile(rows('X', 'Y'))).toEqual([
      'cleanup A',
      'cleanup B',
      'remove anchor',
      'clear list',
      'insert anchor before end',
      // the container stays where it is while the rows go in
      'create X@0 at anchor',
      'insert X before anchor',
      'create Y@1 at anchor',
      'insert Y before anchor',
    ]);
    expect(order()).toEqual(['X', 'Y', 'anchor']);
  });

  test('same length, new first and last keys: a row between them that is still there is kept', () => {
    const { reconcile, order } = setup();
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    const log = reconcile([...rows('X'), b!, ...rows('Y')]);
    expect(log.filter((entry) => /B/.test(entry) && !/ (at|before) B/.test(entry))).toEqual([]);
    expect(order()).toEqual(['X', 'B', 'Y', 'anchor']);
  });
});

describe('general path with static nodes around the rows', () => {
  const statics = () => ({
    before: [new FakeNode('head'), new FakeNode('#comment', false)],
    after: [new FakeNode('#text', false), new FakeNode('tail')],
  });

  test('a static element before the rows stays in place through a general reorder', () => {
    const { reconcile, order } = setup(statics());
    const [a, b, c] = rows('A', 'B', 'C');
    reconcile([a!, b!, c!]);
    expect(order()).toEqual(['head', '#comment', 'A', 'B', 'C', 'anchor', '#text', 'tail']);
    expect(reconcile([c!, ...rows('X'), a!])).toEqual([
      'cleanup B',
      'remove B',
      'create X@1 at C',
      'insert X before C',
      'insert C before A',
      'insert A before anchor',
    ]);
    expect(order()).toEqual(['head', '#comment', 'C', 'X', 'A', 'anchor', '#text', 'tail']);
  });

  test('a new first row lands after the static element, before the old first row', () => {
    const { reconcile, order } = setup(statics());
    const [a, b] = rows('A', 'B');
    reconcile([a!, b!]);
    expect(reconcile([...rows('X'), b!, a!, ...rows('Y')])).toEqual([
      'create X@0 at A',
      'insert X before A',
      'create Y@3 at anchor',
      'insert Y before anchor',
      'insert A before Y',
    ]);
    expect(order()).toEqual(['head', '#comment', 'X', 'B', 'A', 'Y', 'anchor', '#text', 'tail']);
  });

  test('all new rows with a different length keep both static elements', () => {
    const { reconcile, order } = setup(statics());
    reconcile(rows('A', 'B'));
    reconcile(rows('X', 'Y', 'Z'));
    expect(order()).toEqual(['head', '#comment', 'X', 'Y', 'Z', 'anchor', '#text', 'tail']);
  });

  test('a complete same-length replacement keeps every static node in the container', () => {
    const { reconcile, order } = setup(statics());
    reconcile(rows('A', 'B'));
    expect(reconcile(rows('X', 'Y'))).toEqual([
      'cleanup A',
      'cleanup B',
      // static nodes share the container, so the rows are removed one by one instead of clearing it
      'remove A',
      'remove B',
      'create X@0 at anchor',
      'insert X before anchor',
      'create Y@1 at anchor',
      'insert Y before anchor',
    ]);
    expect(order()).toEqual(['head', '#comment', 'X', 'Y', 'anchor', '#text', 'tail']);
  });

  test('clearing the list keeps every static node in the container', () => {
    const { reconcile, order } = setup(statics());
    reconcile(rows('A', 'B'));
    expect(reconcile([])).toEqual(['cleanup A', 'cleanup B', 'remove A', 'remove B']);
    expect(order()).toEqual(['head', '#comment', 'anchor', '#text', 'tail']);
    reconcile(rows('C'));
    expect(order()).toEqual(['head', '#comment', 'C', 'anchor', '#text', 'tail']);
  });

  test('a static node only before the rows also keeps them from being cleared at once', () => {
    const { reconcile, order } = setup({ before: [new FakeNode('head')] });
    reconcile(rows('A', 'B'));
    expect(reconcile([])).toEqual(['cleanup A', 'cleanup B', 'remove A', 'remove B']);
    expect(order()).toEqual(['head', 'anchor']);
  });

  test('a static node only after the anchor also keeps the rows from being cleared at once', () => {
    const { reconcile, order } = setup({ after: [new FakeNode('tail')] });
    reconcile(rows('A'));
    expect(reconcile([])).toEqual(['cleanup A', 'remove A']);
    expect(order()).toEqual(['anchor', 'tail']);
  });
});

describe('same-length reorder pass: more than two displaced rows before a new key', () => {
  // Until it was fixed, the reorder pass stopped after the third displaced row (`mismatchCount > 2`)
  // without checking the remaining keys, took the "all keys exist" branch and threw a TypeError
  // part-way through the moves. It now checks every key first, so a missing one sends the
  // update to the general path.
  test('the general path runs: the missing row is cleaned up, the new one created', () => {
    const { reconcile, order } = setup();
    const [a, b, c, d] = rows('A', 'B', 'C', 'D');
    reconcile([a!, b!, c!, d!]);
    expect(reconcile([c!, a!, b!, ...rows('X')])).toEqual([
      'cleanup D',
      'remove D',
      'create X@3 at anchor',
      'insert X before anchor',
      // the last row goes first: one move, not one for each row it passes
      'insert C before A',
    ]);
    expect(order()).toEqual(['C', 'A', 'B', 'X', 'anchor']);

    reconcile(rows('P', 'Q'));
    expect(order()).toEqual(['P', 'Q', 'anchor']);
  });

  test('a row updated by the pass is not updated again by the general path', () => {
    const { reconcile, order } = setup();
    const [a, b, c, d] = rows('A', 'B', 'C', 'D');
    reconcile([a!, b!, c!, d!]);
    const b2 = { id: 'B', v: 2 };
    expect(reconcile([b2, c!, a!, ...rows('X')])).toEqual([
      'update B@0 v2',
      'cleanup D',
      'remove D',
      'create X@3 at anchor',
      'insert X before anchor',
      'insert A before X',
    ]);
    expect(order()).toEqual(['B', 'C', 'A', 'X', 'anchor']);
  });

  test('two displaced rows before the new key take the general path instead', () => {
    const { reconcile, order } = setup();
    const [a, b, c, d] = rows('A', 'B', 'C', 'D');
    reconcile([a!, b!, c!, d!]);
    reconcile([b!, a!, ...rows('X'), d!]);
    expect(order()).toEqual(['B', 'A', 'X', 'D', 'anchor']);
  });
});
