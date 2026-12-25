/**
 * The rows of a `repeat()` (list.ts): which rows are made, updated, moved and ended, in what order, and where they
 * stand in the page. The fake DOM logs each operation. The list's anchor is a comment, as in compiled code.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { __batchRows, __eachRow, __empty, __endRows, __list, __rowOf, __select, type Row } from './list.js';
import { computed, effect, signal, untrack } from './signal.js';

let ops: string[] = [];

class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  isConnected = false;
  clonedFrom: FakeNode | null = null;
  ownerDocument = { createDocumentFragment: () => new FakeNode('#fragment', false) };
  constructor(
    public readonly name: string,
    public readonly isElement = true,
  ) {}

  get localName(): string {
    return this.name;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  get firstElementChild(): FakeNode | null {
    return this.childNodes.find((node) => node.isElement) ?? null;
  }
  get nextSibling(): FakeNode | null {
    const siblings = this.parentNode?.childNodes ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  get nextElementSibling(): FakeNode | null {
    let node = this.nextSibling;
    while (node && !node.isElement) node = node.nextSibling;
    return node;
  }
  cloneNode(): FakeNode {
    const copy = new FakeNode(this.name, this.isElement);
    copy.clonedFrom = this;
    for (const child of this.childNodes) copy.put(child.cloneNode(), null);
    return copy;
  }
  set textContent(_value: string) {
    ops.push(`clear ${this.name}`);
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
  }
  append(child: FakeNode): void {
    if (this.name !== '#fragment') ops.push(`insert ${child.name} before end`);
    this.put(child, null);
  }
  insertBefore(node: FakeNode, ref: FakeNode): void {
    if (ref.parentNode !== this) throw new Error(`${ref.name} is not in ${this.name}`);
    ops.push(`insert ${node.name} before ${ref.name}`);
    this.put(node, ref);
  }
  moveBefore(child: FakeNode, ref: FakeNode | null): void {
    ops.push(`move ${child.name} before ${ref ? ref.name : 'end'}`);
  }
  remove(): void {
    if (!this.parentNode) return;
    ops.push(`remove ${this.name}`);
    this.detach();
  }
  put(node: FakeNode, ref: FakeNode | null): void {
    if (node.name === '#fragment') {
      for (const child of [...node.childNodes]) this.put(child, ref);
      return;
    }
    if (node.parentNode) node.detach();
    node.parentNode = this;
    this.childNodes.splice(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, 0, node);
  }
  private detach(): void {
    this.parentNode!.childNodes.splice(this.parentNode!.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }
}

interface Item {
  id: string;
  v: number;
}
const items = (...ids: string[]): Item[] => ids.map((id) => ({ id, v: 0 }));

/** The names `customElements` knows */
const custom = new Set<string>();
const before = new Map<string, unknown>();
beforeAll(() => {
  const fakes = {
    customElements: { get: (name: string) => custom.has(name) || undefined },
  };
  for (const [name, fake] of Object.entries(fakes)) {
    before.set(name, (globalThis as any)[name]);
    (globalThis as any)[name] = fake;
  }
});
afterAll(() => {
  for (const [name, value] of before) {
    if (value === undefined) delete (globalThis as any)[name];
    else (globalThis as any)[name] = value;
  }
});
beforeEach(() => void (ops = []));

interface Layout {
  before?: string[];
  after?: string[];
  trackIndex?: boolean;
  key?: (item: Item, index: number) => string | number;
}

/** A list in a container with static nodes before the rows and after the anchor, as compiled templates lay them out */
const setup = (layout: Layout = {}) => {
  const host = new FakeNode('host');
  const list = new FakeNode('list');
  const anchor = new FakeNode('anchor', false);
  host.put(list, null);
  for (const name of layout.before ?? []) list.put(new FakeNode(name, name[0] !== '#'), null);
  list.put(anchor, null);
  for (const name of layout.after ?? []) list.put(new FakeNode(name, name[0] !== '#'), null);

  const rows: Row<Item>[] = [];
  const key = layout.key ?? 'id';
  const create = (item: Item, index: number, ref: ChildNode): Row<Item> => {
    if (item.id === 'bad') throw new Error('no user');
    ops.push(`create ${item.id}@${index} at ${(ref as unknown as FakeNode).name}`);
    const el = new FakeNode(item.id) as unknown as Element;
    ref.parentNode!.insertBefore(el, ref);
    return {
      el,
      value: item,
      key: typeof key === 'string' ? item.id : key(item, index),
      i: index,
      update: (next, i) => ops.push(`update ${next.id}@${i} v${next.v}`),
      cleanups: [() => ops.push(`cleanup ${item.id}`)],
    };
  };
  const show = __list<Item>(rows, anchor as unknown as ChildNode, __eachRow(create), key, layout.trackIndex);
  return {
    host,
    list,
    anchor,
    rows,
    order: () => list.childNodes.map((node) => node.name),
    /** Shows the items and gives what was done for it */
    show: (next: readonly Item[] | null | undefined): string[] => {
      ops = [];
      show(next);
      return ops;
    },
    row: (id: string) => rows.find((row) => row.key === id),
  };
};

describe('rows that stay where they are', () => {
  test('an identical item needs nothing, and a new object of its key is shown by its row', () => {
    const { show, order, row } = setup();
    const [a, b, c] = items('A', 'B', 'C');
    show([a!, b!, c!]);
    expect(show([a!, b!, c!])).toEqual([]);
    const b2 = { id: 'B', v: 1 };
    expect(show([a!, b2, c!])).toEqual(['update B@1 v1']);
    expect(row('B')!.value).toBe(b2);
    expect(order()).toEqual(['A', 'B', 'C', 'anchor']);
  });

  test('a key is worked out for a changed item, and for no other', () => {
    let calls = 0;
    const { show } = setup({ key: (item) => (calls++, item.id) });
    const all = items(...Array.from({ length: 100 }, (_, i) => `R${i}`));
    show(all);
    calls = 0;
    show([...all]);
    expect(calls).toBe(0);
    expect(show(all.map((item, i) => (i % 10 ? item : { ...item, v: 1 })))).toHaveLength(10);
    expect(calls).toBe(10);
  });

  test('no list, null or undefined, is an empty one', () => {
    const { show, order } = setup();
    show(null);
    show(items('A'));
    show(undefined);
    expect(order()).toEqual(['anchor']);
  });
});

describe('rows added', () => {
  test('at the end: before the anchor, in order, and changed items among the others are shown', () => {
    const { show, order } = setup();
    const [a, b] = items('A', 'B');
    show([a!, b!]);
    expect(show([a!, { id: 'B', v: 1 }, ...items('C', 'D')])).toEqual([
      'update B@1 v1',
      'create C@2 at anchor',
      'insert C before anchor',
      'create D@3 at anchor',
      'insert D before anchor',
    ]);
    expect(order()).toEqual(['A', 'B', 'C', 'D', 'anchor']);
  });

  test('before the others, or between two: nothing else moves', () => {
    const { show, order } = setup();
    const [a, b, c] = items('A', 'B', 'C');
    show([a!, b!, c!]);
    expect(show([...items('X', 'Y'), a!, b!, c!])).toEqual([
      'create X@0 at A',
      'insert X before A',
      'create Y@1 at A',
      'insert Y before A',
    ]);
    const next = [...items('X', 'Y'), a!, ...items('Z'), b!, c!];
    expect(show(next).filter((op) => !op.startsWith('update'))).toEqual(['create Z@3 at B', 'insert Z before B']);
    expect(order()).toEqual(['X', 'Y', 'A', 'Z', 'B', 'C', 'anchor']);
  });
});

describe('rows removed', () => {
  test('the first, one in the middle, the last, and several', () => {
    const [a, b, c, d, e] = items('A', 'B', 'C', 'D', 'E');
    const from = (next: Item[]) => {
      const list = setup();
      list.show([a!, b!, c!, d!, e!]);
      return [list.show(next), list.order()];
    };
    expect(from([b!, c!, d!, e!])).toEqual([
      ['cleanup A', 'remove A'],
      ['B', 'C', 'D', 'E', 'anchor'],
    ]);
    expect(from([a!, b!, d!, e!])).toEqual([
      ['cleanup C', 'remove C'],
      ['A', 'B', 'D', 'E', 'anchor'],
    ]);
    expect(from([a!, b!, c!, d!])).toEqual([
      ['cleanup E', 'remove E'],
      ['A', 'B', 'C', 'D', 'anchor'],
    ]);
    expect(from([b!, d!])).toEqual([
      ['cleanup A', 'cleanup C', 'cleanup E', 'remove A', 'remove C', 'remove E'],
      ['B', 'D', 'anchor'],
    ]);
  });

  test('kept rows whose item changed show it, each once', () => {
    const { show, row } = setup();
    const [a, b, c] = items('A', 'B', 'C');
    show([a!, b!, c!]);
    const a2 = { id: 'A', v: 1 };
    const c2 = { id: 'C', v: 2 };
    expect(show([a2, c2])).toEqual(['update A@0 v1', 'update C@1 v2', 'cleanup B', 'remove B']);
    expect(row('A')!.value).toBe(a2);
    expect(row('C')!.value).toBe(c2);
    expect(row('B')).toBeUndefined();
  });

  test('all of them: the container is emptied in one step, and the rows end once', () => {
    const { show, order } = setup();
    show(items('A', 'B'));
    const empty = ['cleanup A', 'cleanup B', 'remove anchor', 'clear list', 'insert anchor before end'];
    expect(show([])).toEqual(empty);
    expect(show([])).toEqual([]);
    expect(order()).toEqual(['anchor']);
  });
});

describe('all rows replaced', () => {
  test('by as many, by more and by fewer: the container is emptied first', () => {
    for (const next of [items('X', 'Y'), items('X', 'Y', 'Z'), items('X')]) {
      const { show, order } = setup();
      show(items('A', 'B'));
      expect(show(next)).toEqual([
        'cleanup A',
        'cleanup B',
        'remove anchor',
        'clear list',
        'insert anchor before end',
        ...next.flatMap(({ id }, i) => [`create ${id}@${i} at anchor`, `insert ${id} before anchor`]),
      ]);
      expect(order()).toEqual([...next.map(({ id }) => id), 'anchor']);
    }
  });

  test('a row between them that is still there stays', () => {
    const { show, order } = setup();
    const [a, b, c] = items('A', 'B', 'C');
    show([a!, b!, c!]);
    expect(
      show([...items('X'), b!, ...items('Y')]).filter((op) => /^(insert|remove|update|cleanup) B/.test(op)),
    ).toEqual([]);
    expect(order()).toEqual(['X', 'B', 'Y', 'anchor']);
  });
});

describe('static nodes around the rows', () => {
  const layout = { before: ['head', '#comment'], after: ['#text', 'tail'] };
  const [a, b, c] = items('A', 'B', 'C');

  test('stay where they are when the list is filled, turned, replaced and cleared', () => {
    const { show, order } = setup(layout);
    const around = (...names: string[]) => ['head', '#comment', ...names, 'anchor', '#text', 'tail'];
    show([a!, b!, c!]);
    expect(order()).toEqual(around('A', 'B', 'C'));
    show([c!, ...items('X'), a!]);
    expect(order()).toEqual(around('C', 'X', 'A'));
    show(items('P', 'Q'));
    expect(order()).toEqual(around('P', 'Q'));
    expect(show([])).toEqual(['cleanup P', 'cleanup Q', 'remove P', 'remove Q']);
    expect(order()).toEqual(around());
    show([b!]);
    expect(order()).toEqual(around('B'));
  });

  test('one node is enough to keep the container from being emptied', () => {
    for (const one of [{ before: ['head'] }, { after: ['tail'] }]) {
      const { show } = setup(one);
      show([a!]);
      expect(show([])).toEqual(['cleanup A', 'remove A']);
    }
  });
});

describe('rows that move', () => {
  const [a, b, c, d, e] = items('A', 'B', 'C', 'D', 'E');
  const from = (next: Item[], layout?: Layout) => {
    const list = setup(layout);
    list.show([a!, b!, c!, d!, e!]);
    return { moves: list.show(next), order: list.order().slice(0, -1).join('') };
  };

  test('one row that goes somewhere else is one move, up or down', () => {
    expect(from([e!, a!, b!, c!, d!])).toEqual({ moves: ['insert E before A'], order: 'EABCD' });
    expect(from([b!, c!, d!, e!, a!])).toEqual({ moves: ['insert A before anchor'], order: 'BCDEA' });
    expect(from([a!, c!, d!, b!, e!])).toEqual({ moves: ['insert B before E'], order: 'ACDBE' });
    expect(from([a!, d!, b!, c!, e!])).toEqual({ moves: ['insert D before B'], order: 'ADBCE' });
    expect(from([b!, a!, c!, d!, e!])).toEqual({ moves: ['insert A before C'], order: 'BACDE' });
  });

  test('two rows that change places are two moves, and need no key of the others', () => {
    expect(from([a!, d!, c!, b!, e!])).toEqual({ moves: ['insert D before B', 'insert B before E'], order: 'ADCBE' });
    let calls = 0;
    const { show, order } = setup({ key: (item) => (calls++, item.id) });
    const many = items(...Array.from({ length: 1000 }, (_, i) => `R${i}`));
    show(many);
    calls = 0;
    const next = [...many];
    [next[1], next[998]] = [next[998]!, next[1]!];
    expect(show(next)).toEqual(['insert R998 before R1', 'insert R1 before R999']);
    expect(order().slice(0, 3)).toEqual(['R0', 'R998', 'R2']);
    expect(calls).toBeLessThan(10);
  });

  test('the whole order turned round', () => {
    expect(from([e!, d!, c!, b!, a!]).order).toBe('EDCBA');
  });

  test('with rows that come and go: those that end first, then each in its turn', () => {
    expect(from([{ id: 'B', v: 1 }, a!, ...items('X'), c!, e!])).toEqual({
      moves: ['cleanup D', 'remove D', 'update B@0 v1', 'insert A before C', 'create X@2 at C', 'insert X before C'],
      order: 'BAXCE',
    });
  });

  test('changed items are shown at their new places', () => {
    const { show, row } = setup();
    show([a!, b!, c!, d!, e!]);
    const e2 = { id: 'E', v: 1 };
    expect(show([c!, a!, b!, e2, d!])).toContain('update E@3 v1');
    expect(row('E')!.value).toBe(e2);
  });
});

describe('rows that read their position', () => {
  const [a, b, c, d] = items('A', 'B', 'C', 'D');

  test('are updated when it changes, once, after the rows are in their places', () => {
    const { show, rows } = setup({ trackIndex: true });
    show([a!, b!, c!, d!]);
    const removed = show([a!, c!, d!]);
    expect(removed.slice(0, 2)).toEqual(['cleanup B', 'remove B']);
    expect(removed.slice(2).sort()).toEqual(['update C@1 v0', 'update D@2 v0']);
    show([d!, ...items('X'), a!]);
    expect(rows.map((row) => [row.key, row.i])).toEqual([
      ['D', 0],
      ['X', 1],
      ['A', 2],
    ]);
  });

  test('and in a list whose rows do not, a row that moves is not', () => {
    const { show } = setup();
    show([a!, b!, c!, d!]);
    show([a!, c!, d!]);
    expect(show([d!, c!, a!]).filter((op) => op.startsWith('update'))).toEqual([]);
  });
});

describe('a list with no key, whose rows are known by their position', () => {
  test('shows other items in the rows it has, and adds or ends the last ones', () => {
    const { show, order } = setup({ key: (_, index) => index });
    const [a, b, c] = items('A', 'B', 'C');
    show([a!, b!, c!]);
    expect(show([b!, c!])).toEqual(['update B@0 v0', 'update C@1 v0', 'cleanup C', 'remove C']);
    expect(order()).toEqual(['A', 'B', 'anchor']);
  });
});

describe('a row that throws', () => {
  test('in an empty list: the rows before it are there, and the next write goes on from them', () => {
    const { show, order } = setup();
    const [a, bad, c] = items('A', 'bad', 'C');
    expect(() => show([a!, bad!, c!])).toThrow('no user');
    expect(order()).toEqual(['A', 'anchor']);
    show([a!, c!]);
    expect(order()).toEqual(['A', 'C', 'anchor']);
    expect(() => show([bad!])).toThrow('no user');
    show([]);
    expect(order()).toEqual(['anchor']);
  });

  test('among other rows: the list is still what the page shows, and the next write puts it right', () => {
    const { show, order, rows } = setup();
    const [a, b, c, d, bad, x] = items('A', 'B', 'C', 'D', 'bad', 'X');
    show([a!, b!, c!, d!]);
    expect(() => show([b!, x!, bad!, a!, d!])).toThrow('no user');
    expect(order().slice(0, -1)).toEqual(rows.map((row) => row.key) as string[]);
    show([d!, b!, a!]);
    expect(order()).toEqual(['D', 'B', 'A', 'anchor']);
  });
});

describe('two items with one key', () => {
  test('are an error in a development build, which names the key', () => {
    const { show } = setup();
    expect(() => show(items('A', 'B', 'A'))).toThrow(
      '[thane] Two items of a repeat() have the key "A", the second at index 2.',
    );
    show(items('A', 'B'));
    expect(() => show(items('A', 'B', 'B'))).toThrow('the key "B", the second at index 2');
    expect(() => show(items('B', 'C', 'C', 'D'))).toThrow('the key "C", the second at index 2');
  });
});

describe('an empty list on the page that gets a hundred rows', () => {
  const names = Array.from({ length: 100 }, (_, i) => `R${i}`);
  const hundred = items(...names);
  const fill = names.flatMap((name, i) => [`create ${name}@${i} at anchor`, `insert ${name} before anchor`]);
  const onPage = (layout: Layout = {}) => {
    const made = setup(layout);
    made.list.isConnected = true;
    return made;
  };

  test('its container is moved onto its own place before the rows go in, each time the list fills', () => {
    const { show, order } = onPage();
    expect(show(hundred)).toEqual(['move list before end', ...fill]);
    // More rows go in as they are
    expect(show([...hundred, ...items('X')])).toEqual(['create X@100 at anchor', 'insert X before anchor']);
    show([]);
    expect(show(hundred)).toEqual(['move list before end', ...fill]);
    expect(order()).toEqual([...names, 'anchor']);
  });

  test('a list of fewer rows goes in as it is', () => {
    expect(onPage().show(hundred.slice(1))).not.toContain('move list before end');
  });

  test('a container with other content, one that is not on the page and a custom element stay as they are', () => {
    expect(onPage({ before: ['head'] }).show(hundred)).toEqual(fill);
    expect(onPage({ after: ['tail'] }).show(hundred)).toEqual(fill);
    expect(setup().show(hundred)).toEqual(fill);
    custom.add('list');
    expect(onPage().show(hundred)).toEqual(fill);
    custom.delete('list');
  });

  test('a browser without moveBefore fills the container as it is', () => {
    const { host, show } = onPage();
    (host as any).moveBefore = undefined;
    expect(show(hundred)).toEqual(fill);
  });
});

describe('__batchRows', () => {
  const setupBatch = (fails?: string) => {
    const list = new FakeNode('list');
    const anchor = new FakeNode('anchor', false);
    list.put(anchor, null);
    const template = new FakeNode('tr');
    template.put(new FakeNode('td'), null);
    const rows: Row<Item>[] = [];
    const bound: [string, number][] = [];
    const create = __batchRows<Item>(template as unknown as Element, (el, item, index) => {
      if (item.id === fails) throw new Error('no user');
      bound.push([item.id, index]);
      return { el, value: item, key: item.id, update: () => {} };
    });
    const show = __list(rows, anchor as unknown as ChildNode, create, 'id');
    return { list, rows, bound, show, template };
  };
  const names = (count: number, from = 0) => Array.from({ length: count }, (_, i) => `R${from + i}`);

  test('clones sixteen rows at a time and the rest one by one, each filled before it goes in', () => {
    const { list, rows, bound, show, template } = setupBatch();
    ops = [];
    show(items(...names(35)));
    expect(ops.filter((op) => op.startsWith('insert'))).toEqual([
      'insert #fragment before anchor',
      'insert #fragment before anchor',
      'insert tr before anchor',
      'insert tr before anchor',
      'insert tr before anchor',
    ]);
    expect(bound).toEqual(names(35).map((id, i) => [id, i]));
    expect(rows.map((row) => row.el as unknown as FakeNode)).toEqual(list.childNodes.slice(0, -1));
    expect(new Set(rows.map((row) => row.el)).size).toBe(35);
    for (const node of list.childNodes.slice(0, -1)) expect(node.childNodes.map(({ name }) => name)).toEqual(['td']);
    // The sixteen are cloned from one fragment, made from the template once
    expect((rows[0]!.el as unknown as FakeNode).clonedFrom).not.toBe(template);
    expect((rows[34]!.el as unknown as FakeNode).clonedFrom).toBe(template);
  });

  test('more rows, before the others as well as after them', () => {
    const { list, rows, show } = setupBatch();
    const first = items(...names(20));
    show(first);
    show([...items(...names(20, 100)), ...first, ...items(...names(3, 200))]);
    expect(rows.map((row) => row.key)).toEqual([...names(20, 100), ...names(20), ...names(3, 200)]);
    expect(rows.map((row) => row.el as unknown as FakeNode)).toEqual(list.childNodes.slice(0, -1));
  });

  test('a row that throws leaves out the sixteen it was cloned with', () => {
    const { list, rows, show } = setupBatch('R20');
    expect(() => show(items(...names(40)))).toThrow('no user');
    expect(rows.map((row) => row.key)).toEqual(names(16));
    expect(list.childNodes).toHaveLength(17);
  });
});

test('an update is given the item, the index and the row, which holds the new item', () => {
  const list = new FakeNode('list');
  const anchor = new FakeNode('anchor', false);
  list.put(anchor, null);
  const calls: unknown[] = [];
  const update: Row<Item>['update'] = (item, index, row) => calls.push([item.v, index, row.key, row.value === item]);
  const create = __batchRows<Item>(new FakeNode('tr') as unknown as Element, (el, item) => ({
    el,
    value: item,
    key: item.id,
    update,
  }));
  const show = __list<Item>([], anchor as unknown as ChildNode, create, 'id');
  const [a, b] = items('A', 'B');
  show([a!, b!]);
  show([a!, { id: 'B', v: 1 }]);
  expect(calls).toEqual([[1, 1, 'B', true]]);
});

describe('__empty', () => {
  test('shows its element while there is no item: made once, and gone before the first row comes', () => {
    const { list, anchor, order } = setup();
    let made = 0;
    const make = () => (made++, new FakeNode('none') as unknown as Element);
    const shown: number[] = [];
    const show = __empty<Item>(anchor as unknown as ChildNode, make, (next) => {
      shown.push(next?.length ?? 0);
      expect(list.childNodes).toEqual([anchor]);
    });
    show(items('A'));
    expect(made).toBe(0);
    show([]);
    expect(order()).toEqual(['none', 'anchor']);
    show(items('A', 'B'));
    expect(order()).toEqual(['anchor']);
    show(undefined);
    expect(order()).toEqual(['none', 'anchor']);
    expect(made).toBe(1);
    expect(shown).toEqual([1, 0, 2, 0]);
  });
});

describe('what asks for a row', () => {
  test('__rowOf: the row an event happened in, whatever its item is', () => {
    const list = new FakeNode('list');
    const rows = [0, '', false].map((value, i) => {
      const el = new FakeNode(`row${i}`);
      list.put(el, null);
      return { el: el as unknown as Element, value, key: i, update: () => {} };
    });
    const cell = new FakeNode('td');
    const button = new FakeNode('button');
    (rows[1]!.el as unknown as FakeNode).put(cell, null);
    cell.put(button, null);
    const rowOf = (node: FakeNode) => __rowOf<unknown>(rows, list as unknown as Node, node as unknown as Node);
    expect(rowOf(button)).toBe(rows[1]!);
    expect(rowOf(rows[0]!.el as unknown as FakeNode)).toBe(rows[0]!);
    // A node in the container that is no row, the container itself, and one that has left the page
    const head = new FakeNode('head');
    list.put(head, null);
    expect(rowOf(head)).toBeUndefined();
    expect(rowOf(list)).toBeUndefined();
    expect(rowOf(new FakeNode('gone'))).toBeUndefined();
  });

  test('__select: writes the row that was selected and the one that is, and no other', () => {
    const { rows, show } = setup();
    show(items('A', 'B', 'C'));
    const selected = signal('A');
    const written: string[] = [];
    const stop = __select(rows, selected, (el, on) => written.push(`${(el as unknown as FakeNode).name} ${on}`));
    expect(written).toEqual([]);
    selected('C');
    expect(written.splice(0)).toEqual(['A false', 'C true']);
    show(items('A', 'B'));
    selected('B');
    expect(written.splice(0)).toEqual(['B true']);
    selected('nothing');
    expect(written.splice(0)).toEqual(['B false']);
    stop();
    selected('A');
    expect(written).toEqual([]);
  });

  test('__endRows: ends what every row owns, and takes rows that own nothing', () => {
    const ended: string[] = [];
    const row = (id: string, cleanups?: (() => void)[]) => ({ cleanups, key: id }) as unknown as Row<Item>;
    __endRows([
      row('A', [() => ended.push('a1'), () => ended.push('a2')]),
      row('B'),
      row('C', [() => ended.push('c')]),
    ]);
    expect(ended).toEqual(['a1', 'a2', 'c']);
  });
});

describe('any change at all', () => {
  // A linear congruential generator: the same updates on every run
  let seed = 1;
  const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;

  /** The next items: some of these left out, added, changed and moved */
  const changed = (now: Item[], count: { id: number }): Item[] => {
    let next = now.filter(() => random(6) > 0).map((item) => (random(5) ? item : { ...item, v: item.v + 1 }));
    const add = random(4) ? random(3) : random(24);
    const at = random(next.length + 1);
    next.splice(at, 0, ...Array.from({ length: add }, () => ({ id: `R${count.id++}`, v: 0 })));
    const kind = random(5);
    if (kind === 0) next.reverse();
    if (kind === 1)
      next = next
        .map((item) => ({ item, by: random(1000) }))
        .sort((x, y) => x.by - y.by)
        .map(({ item }) => item);
    if (kind === 2 && next.length > 1) {
      const [i, j] = [random(next.length), random(next.length)];
      [next[i], next[j]] = [next[j]!, next[i]!];
    }
    if (kind === 3 && next.length > 1) next.splice(random(next.length), 0, next.splice(random(next.length), 1)[0]!);
    return next;
  };

  for (const trackIndex of [false, true]) {
    test(`ends with the page showing the items, each row its own${trackIndex ? ', and its position' : ''}`, () => {
      for (let round = 0; round < 60; round++) {
        const { show, order, rows } = setup({
          trackIndex,
          ...(round % 2 ? { before: ['head'], after: ['tail'] } : {}),
        });
        const count = { id: 0 };
        let now: Item[] = [];
        for (let step = 0; step < 40; step++) {
          const next = random(12) ? changed(now, count) : [];
          const were = new Map(rows.map((row) => [row.key, row]));
          const old = new Map(now.map((item) => [item.id, item]));
          const done = show(next);
          const ids = next.map(({ id }) => id);
          expect(order().filter((name) => name[0] === 'R')).toEqual(ids);
          expect(order().at(round % 2 ? -2 : -1)).toBe('anchor');
          expect(rows.map(({ key, value }) => [key, value])).toEqual(next.map((item) => [item.id, item]));
          // A row stays its key's, a new one is made for a new key, and one whose key is gone ends, once
          for (const row of rows) if (were.has(row.key)) expect(row).toBe(were.get(row.key)!);
          const said = (what: string) => done.filter((op) => op.startsWith(what)).map((op) => /R\d+/.exec(op)![0]);
          expect(said('create')).toEqual(ids.filter((id) => !old.has(id)));
          expect(said('cleanup').sort()).toEqual([...old.keys()].filter((id) => !ids.includes(id)).sort());
          // An update for each item that changed, and with positions for each row that has another
          const moved = (id: string) => trackIndex && now.findIndex((item) => item.id === id) !== ids.indexOf(id);
          const due = next.filter((item) => old.has(item.id) && (old.get(item.id) !== item || moved(item.id)));
          expect([...new Set(said('update'))].sort()).toEqual(due.map(({ id }) => id).sort());
          if (!trackIndex) expect(said('update')).toHaveLength(due.length);
          else expect(rows.map((row) => row.i)).toEqual(ids.map((_, i) => i));
          now = next;
        }
      }
    });
  }
});

describe('a list from a computed, whose rows write their signal as they are updated', () => {
  // A compiled row with a `when()` in it keeps its item in a signal, and its update writes that signal. The list
  // is told by a computed, and an effect writes what that computed reads when the loaded list changes
  test('a row fewer while an effect writes what the list reads: one update after the other', () => {
    const list = new FakeNode('list');
    const anchor = new FakeNode('anchor', false);
    list.put(anchor, null);
    const log: string[] = [];
    const show = __list<Item>(
      [],
      anchor as unknown as ChildNode,
      __eachRow((item, _index, ref) => {
        const el = new FakeNode(item.id) as unknown as Element;
        ref.parentNode!.insertBefore(el, ref);
        const row = signal(item);
        row.subscribe((next) => log.push(`${next.id} v${next.v}`), true);
        return { el, value: item, key: item.id, update: (next) => void row(next) };
      }),
      'id',
    );

    const loaded = signal(items('A', 'B', 'C'));
    const settled = signal(0);
    // New objects on every run, as a list worked out from what was loaded and what is being saved
    const shown = computed(() => loaded().map((row) => ({ ...row, v: settled() })));
    effect(() => {
      loaded();
      untrack(() => settled(settled() + 1));
    });
    show(shown());
    shown.subscribe((next) => {
      log.push(`list of ${next.length}`);
      show(next);
      log.push('list done');
    }, true);

    const errors: unknown[] = [];
    const original = globalThis.queueMicrotask;
    globalThis.queueMicrotask = (run: () => void) => {
      try {
        run();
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
    expect(list.childNodes.map((node) => node.name)).toEqual(['A', 'B', 'anchor']);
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
