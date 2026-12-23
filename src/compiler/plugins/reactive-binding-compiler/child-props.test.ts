/**
 * A child's props that read a signal stay live (child-props.ts). Where a parent calls a child, a prop whose value
 * reads a signal is passed as a getter, with the signals it reads under the runtime's hidden key (`__pk`); one
 * that is followed as it runs, or reads a list row, is kept in a signal of the parent's. In the child, a binding
 * that reads a prop subscribes to what the parent passed under that key (`_pf`).
 *
 * A table from a callee's text to its kind stands for the build's type check. The browser tests are
 * e2e/tests/hardening.spec.ts ("props that read a signal stay live") and Finding 2 in e2e/tests/findings.spec.ts.
 */
import { describe, expect, test } from 'bun:test';
import type { CalleeKind } from '../../utils/callee-kinds.js';
import { transformDefineComponentSource } from './index.js';

const KINDS: Record<string, CalleeKind> = {
  'price': 'signal',
  'store.price': 'signal',
  'fmt': 'function',
  'todo.done': 'signal',
  'owner': 'signal',
  'owner().nick': 'signal',
  'props.format': 'function',
};

const NAMES = { components: new Map([['Card', { selector: 'x-card' }]]), fragments: new Map() };
let fileId = 0;

/**
 * Compiles a component with `template` and `setup`; its props are `label`, `show`, `rows`, `count` and `format`,
 * and `parameter` is what its setup takes
 */
const compile = (
  template: string,
  setup = '',
  kinds: Record<string, CalleeKind> | null = KINDS,
  parameter = '{ props }',
): string => {
  const source = `import { defineComponent, signal, html, when, repeat, type ReadonlySignal } from 'thane';
import { price, fmt, untyped } from './store.js';
import * as store from './store.js';
type Props = { label: string; show: boolean; rows: { id: number }[]; count: ReadonlySignal<number>; format: (n: number) => string };
export const App = defineComponent<Props>((${parameter}) => {
  const n = signal(1);
  const m = signal(2);
  const todos = signal([{ id: 1, done: signal(false), title: 'a' }]);
  const owner = signal<{ nick: () => string; name: string } | null>(null);
  ${setup}
  return { template: html\`${template}\` };
});
`;
  const types = kinds && {
    has: () => true,
    mayBeMissing: () => false,
    reportedUncalled: () => false,
    referencesOf: () => undefined,
    mayBeFunction: () => false,
    runsGetter: () => false,
    kindAt: (_file: string, start: number, end: number, members: readonly string[] = []) =>
      kinds[[source.slice(start, end), ...members].join('.')] ?? 'unknown',
  };
  const out = transformDefineComponentSource(
    source,
    `/virtual/child-props-${fileId++}.ts`,
    NAMES,
    types ? { types } : {},
  );
  if (out === null) throw new Error('not compiled');
  return out;
};

const runtimeImports = (out: string): string => out.split('\n').find((line) => line.includes("'thane/runtime'"))!;

describe('a prop whose value reads a signal is passed as a getter, with the signals it reads', () => {
  test('one signal: the child follows it', () => {
    const out = compile('<p>${Card({ label: n() > 5 ? "big" : "small" })}</p>');
    expect(out).toContain('__dc(Card.__f(_ns[1], { get label() { return n() > 5 ? "big" : "small"; }, [__pk]: n }))');
    expect(runtimeImports(out)).toContain('__pk');
    expect(out).not.toContain('__track');
  });

  test('several props and several signals: one thing to follow for the whole child', () => {
    const out = compile('<p>${Card({ a: n() + 1, b: `${n()} of ${m()}`, c: price(), d: store.price() })}</p>');
    expect(out).toContain(
      '{ get a() { return n() + 1; }, get b() { return `${n()} of ${m()}`; }, get c() { return price(); }, ' +
        'get d() { return store.price(); }, [__pk]: __any(n, m, price, store.price) }',
    );
    expect(runtimeImports(out)).toContain('__any');
  });

  test('a helper of the component: the signals its body reads', () => {
    const out = compile('<p>${Card({ label: describe(n()) })}</p>', 'const describe = (x: number) => x + m();');
    expect(out).toContain('{ get label() { return describe(n()); }, [__pk]: __any(m, n) }');
  });

  test("a signal prop of the parent's, read: the child follows that signal", () => {
    const out = compile('<p>${Card({ label: props.count() + 1 })}</p>');
    expect(out).toContain('{ get label() { return props.count() + 1; }, [__pk]: props.count }');
  });

  test('in a branch, and with the value the branch is given', () => {
    const out = compile('${when(owner(), (o) => html`<b>${Card({ name: o.name, n: n() })}</b>`)}');
    expect(out).toContain(
      '__dc(Card.__f(_cm0, { get name() { return owner().name; }, get n() { return n(); }, [__pk]: __any(owner, n) }))',
    );
  });

  test('a getter the source writes itself is followed the same', () => {
    const out = compile('<p>${Card({ get label() { return n() > 1 ? "a" : "b"; } })}</p>');
    expect(out).toContain('{ get label() { return n() > 1 ? "a" : "b"; }, [__pk]: n }');
  });

  test('a name the type check cannot place is a signal as written, checked as the parent mounts', () => {
    const out = compile('<p>${Card({ label: untyped() })}</p>');
    expect(out).toContain('{ get label() { return untyped(); }, [__pk]: untyped }');
    expect(out).toContain("&& untyped != null && typeof untyped.subscribe !== 'function') throw new Error(");
  });

  test('a signal that may be missing cannot be followed (THANE018)', () => {
    expect(() => compile('<p>${Card({ label: found?.() })}</p>', 'const found = [n].find(Boolean);')).toThrow(
      'THANE018',
    );
  });
});

describe('what is passed as written', () => {
  test('a value that reads no signal, a function, a signal handed over, and no props at all', () => {
    const out = compile(
      '<p>${Card({ label: "x", size: 3, on: () => n(n() + 1), pick: function () { return m(); }, n, count: m, title: props })}${Card()}</p>',
    );
    expect(out).toContain(
      '__dc(Card.__f(_ns[1], { label: "x", size: 3, on: () => n(n() + 1), pick: function () { return m(); }, n, count: m, title: props }))',
    );
    expect(out).toContain('__dc(Card.__f(_ns[2], {}))');
    expect(runtimeImports(out)).not.toMatch(/__pk|__pf|__any|__track/);
  });

  test('a template (a slot) follows what it reads itself; the props beside it are live', () => {
    const out = compile('<p>${Card({ title: n(), body: html`<i>${m()}</i>` })}</p>');
    expect(out).toMatch(/\{ get title\(\) \{ return n\(\); \}, body: \{ t: \w+, b: \(_ctx, _ns\) => \{/);
    expect(out).toContain('[__pk]: n })');
    expect(out).toContain('m.subscribe(');
  });

  test("the parent's own props, handed on whole, are the object it was given", () => {
    const out = compile('<p>${Card(props)}</p>');
    expect(out).toContain('__dc(Card.__f(_ns[1], props))');
  });
});

describe('a prop that is followed as it runs is kept in a signal of the parent', () => {
  test('a function of another file: an effect writes the signal before the child mounts, and the getter reads it', () => {
    const out = compile('<p>${Card({ label: fmt(n()), size: 3 })}</p>');
    expect(out).toContain('const _lv0_0 = __sig(), _lt0_0 = __track(() => { _lv0_0(fmt(n())); });');
    expect(out).toContain('_subs.push(_lt0_0);');
    expect(out).toContain('__dc(Card.__f(_ns[1], { get label() { return _lv0_0(); }, size: 3, [__pk]: _lv0_0 }))');
    expect(out.indexOf('const _lv0_0')).toBeLessThan(out.indexOf('Card.__f('));
  });

  test('a signal reached through a value that changes, and a getter that calls a function', () => {
    const out = compile(
      '${when(owner(), (o) => html`<b>${Card({ nick: o.nick() })}</b>`)}<p>${Card({ get f() { return fmt(n()); } })}</p>',
    );
    expect(out).toContain('__track(() => { _lv0_0(owner().nick()); })');
    expect(out).toContain('__track(() => { _lv1_0((() => { return fmt(n()); })()); })');
    expect(out).toContain('{ get f() { return _lv1_0(); }, [__pk]: _lv1_0 }');
  });

  test('each child has its own signals', () => {
    const out = compile('<p>${Card({ a: fmt(n()), b: fmt(m()) })}</p><p>${Card({ a: fmt(m()) })}</p>');
    expect(out).toContain(
      '{ get a() { return _lv0_0(); }, get b() { return _lv0_1(); }, [__pk]: __any(_lv0_0, _lv0_1) }',
    );
    expect(out).toContain('{ get a() { return _lv1_0(); }, [__pk]: _lv1_0 }');
  });
});

describe('a child in a list row', () => {
  const row = (props: string, parameters = 'todo'): string =>
    compile(`<ul>\${repeat(todos(), (${parameters}) => html\`<li>\${Card(${props})}</li>\`, { key: 'id' })}</ul>`);

  test("a prop that reads the row's item and no signal is a value: the child is mounted again for another one", () => {
    const out = row('{ item: todo, title: todo.title }');
    expect(out).toContain('const _cd0 = __rc(Card, _cm0, { item: todo, title: todo.title });');
    expect(out).toContain('update: (todo) => { _cd0.u({ item: todo, title: todo.title }); }');
    expect(out).not.toContain('__pk');
  });

  test('a prop that reads a signal and not the row is a getter, which gives the same value for any item', () => {
    const out = row('{ item: todo, theme: price() }');
    expect(out).toContain('__rc(Card, _cm0, { item: todo, get theme() { return price(); }, [__pk]: price });');
  });

  test("a prop that reads a signal and the row's item reads the item through the row's signal", () => {
    const out = row('{ done: todo.done() ? "y" : "n", mixed: price() + todo.title }');
    expect(out).toContain('const todo$ = __sig(todo);');
    expect(out).toContain('const _lv0_0 = __sig(), _lt0_0 = __track(() => { _lv0_0(todo$().done() ? "y" : "n"); });');
    expect(out).toContain('const _lv0_1 = __sig(), _lt0_1 = __track(() => { _lv0_1(price() + todo$().title); });');
    // No prop is a value that reads the row: the child is mounted once, and the row's update writes its signal
    expect(out).toContain(
      'cleanups: [_lt0_0, _lt0_1, __dc(Card.__f(_cm0, { get done() { return _lv0_0(); }, get mixed() { return _lv0_1(); }, ' +
        '[__pk]: __any(_lv0_0, _lv0_1) }))], value: todo, update: (todo) => { todo$(todo); } };',
    );
  });

  test('the index too: the list refreshes the rows that move', () => {
    const out = row('{ pos: i + n() }', 'todo, i');
    expect(out).toContain('const i$ = __sig(i);');
    expect(out).toContain('__track(() => { _lv0_0(i$() + n()); })');
    expect(out).toContain('update: (todo, i) => { i$(i); } };');
    expect(out).toContain("'id', undefined, true);");
  });

  test('a row that is the child itself', () => {
    const out = compile(
      "<ul>${repeat(todos(), (todo) => Card({ item: todo, done: todo.done() }), { key: 'id' })}</ul>",
    );
    expect(out).toContain('const todo$ = __sig(todo);');
    expect(out).toContain('const _lv_b0_0 = __sig(), _lt_b0_0 = __track(() => { _lv_b0_0(todo$().done()); });');
    expect(out).toContain(
      'const _cd = __rc(Card, _el, { item: todo, get done() { return _lv_b0_0(); }, [__pk]: _lv_b0_0 });',
    );
    expect(out).toContain(
      'cleanups: [_lt_b0_0, _cd.d], value: todo, update: (todo) => { _cd.u({ item: todo, get done() { return _lv_b0_0(); }, [__pk]: _lv_b0_0 }); todo$(todo); } };',
    );
  });

  test("a child in a branch of a row reads the row's item through the row's signal as well", () => {
    const out = compile(
      "<ul>${repeat(todos(), (todo) => html`<li>${when(n() > 1, html`<b>${Card({ done: todo.done(), t: todo.title })}</b>`)}</li>`, { key: 'id' })}</ul>",
    );
    expect(out).toContain('__track(() => { _lv0_0(todo$().done()); })');
    // `t` is a value that reads the item: the child gets its props again for the row's new item
    expect(out).toContain(
      'todo$.subscribe(() => _cd0.u({ get done() { return _lv0_0(); }, t: todo.title, [__pk]: _lv0_0 }), true)',
    );
  });
});

describe('props that cannot be followed prop by prop', () => {
  test('a spread that reads a signal: the child is given its props again, and mounts again when they differ', () => {
    const out = compile('<p>${Card({ ...opts(), a: 1 })}</p>', 'const opts = signal({});');
    expect(out).toContain('const _cd0 = __rc(Card, _ns[1], { ...opts(), a: 1 });');
    expect(out).toContain('const _cp0 = __sig();');
    expect(out).toContain('_subs.push(__track(() => { _cp0({ ...opts(), a: 1 }); }));');
    expect(out).toContain('_subs.push(_cp0.subscribe(() => _cd0.u(_cp0()), true));');
  });

  test("the parent's own props, spread, and props that are not written out", () => {
    const out = compile('<p>${Card({ ...props })}${Card(make(n()))}</p>', 'const make = (x: number) => ({ x });');
    expect(out).toContain('_subs.push(__track(() => { _cp0({ ...props }); }));');
    expect(out).toContain('const _cd1 = __rc(Card, _ns[2], make(n()));');
    expect(out).toContain('_subs.push(__track(() => { _cp1(make(n())); }));');
  });

  test('a spread that reads no signal is passed as written, beside props that are live', () => {
    const out = compile('<p>${Card({ ...plain, b: n() })}</p>', 'const plain = { x: 1 };');
    expect(out).toContain('__dc(Card.__f(_ns[1], { ...plain, get b() { return n(); }, [__pk]: n }))');
    expect(out).not.toContain('__rc');
  });
});

describe('in the child, a binding that reads a prop follows what the parent passed', () => {
  test('text, an attribute, a class and a member of a prop', () => {
    const out = compile(
      '<p class=${props.label ? "a" : "b"} title=${props.label}>${props.label} ${props.rows.length}</p>',
    );
    expect(out).toContain('const _pf = __pf(_ctx.props);');
    expect(out.match(/_pf\.subscribe\(_upd_\w+, true\)/g)).toHaveLength(4);
    expect(runtimeImports(out)).toContain('__pf');
  });

  test('beside a signal of its own: both are followed', () => {
    const out = compile('<p>${props.label + n()}</p>');
    expect(out).toMatch(/_pf\.subscribe\(_upd_b0_0, true\)/);
    expect(out).toMatch(/n\.subscribe\(_upd_b0_0, true\)/);
  });

  test('a helper of the component that reads a prop', () => {
    const out = compile('<p>${shout()}</p>', 'const shout = () => props.label + "!";');
    expect(out).toMatch(/_pf\.subscribe\(_upd_b0_0, true\)/);
  });

  test('a binding that is followed as it runs reads the prop as it runs, and subscribes to nothing', () => {
    const out = compile('<p>${fmt(props.label)}</p>');
    expect(out).toMatch(/__track\(\(\) => \{ if \(_pv_b0_0 !== \(_pv_b0_0 = fmt\(props\.label\)\)\)/);
    expect(out).not.toContain('_pf');
  });

  test('a condition and the source of a list', () => {
    const out = compile(
      '${when(props.show, html`<b>on</b>`)}<ul>${repeat(props.rows, (row) => html`<li>${row.id} ${props.label}</li>`)}</ul>',
    );
    expect(out).toMatch(/__bindIfExpr\(_ws_b\d+, _we_b\d+, \[_pf\], \(\) => props\.show,/);
    expect(out).toMatch(/const _rsrc_b\d+_0 = _pf;/);
    // A row's binding that reads a prop follows the props, as it would a signal of the component
    expect(out).toMatch(
      /_cleanups\.push\(_pf\.subscribe\(\(\) => \{ \w+\.data = \(props\.label\) \?\? ''; \}, true\)\);/,
    );
  });

  test('a prop handed on to a child of its own follows the same', () => {
    const out = compile('<p>${Card({ title: props.label, n: n() })}</p>');
    expect(out).toContain('const _pf = __pf(_ctx.props);');
    expect(out).toContain('{ get title() { return props.label; }, get n() { return n(); }, [__pk]: __any(_pf, n) }');
  });

  test('a signal prop that is called, a function prop and a handler are compiled as before', () => {
    const out = compile(
      '<p title=${props.format(n())}>${props.count()}</p><button @click=${props.format}>a</button><button @click=${() => props.format(1)}>b</button>',
    );
    expect(out).toContain('props.count.subscribe(');
    expect(out).toMatch(/__track\(\(\) => \{ if \(_pv_b\d+_0 !== \(_pv_b\d+_0 = props\.format\(n\(\)\)\)\)/);
    expect(out).not.toContain('_pf');
    expect(runtimeImports(out)).not.toContain('__pf');
  });

  test('the props read whole, or by a key, are any of them', () => {
    const out = compile(
      '<p title=${props["label"]}>${describe(props)}</p>${Card({ all: props, one: props.label })}${Card({ ...props })}',
      'const describe = (p: Props) => p.label + "!";',
    );
    expect(out.match(/_pf\.subscribe\(_upd_\w+, true\)/g)).toHaveLength(2);
    // Handed on under a name they are the object itself; spread, they are read where the child is given its props
    expect(out).toContain('{ all: props, get one() { return props.label; }, [__pk]: _pf }');
    expect(out).toContain('__track(() => { _cp1({ ...props }); })');
  });

  test('a setup that gives its props another name: that name is the props, and `props` is not', () => {
    const out = compile(
      '<p title=${p.label}>${props}</p>${Card({ one: p.label })}',
      'const props = 3;',
      KINDS,
      '{ props: p }',
    );
    expect(out).toContain('const _pf = __pf(_ctx.props);');
    expect(out.match(/_pf\.subscribe\(/g)).toHaveLength(1);
    expect(out).toContain('{ get one() { return p.label; }, [__pk]: _pf }');
  });

  test('a setup that takes its context whole reads them as `ctx.props`', () => {
    const out = compile(
      '<p title=${ctx.props.label}>${ctx.root.id} ${describe(ctx.props)}</p>',
      'const describe = (p: Props) => p.label + "!";',
      KINDS,
      'ctx',
    );
    expect(out.match(/_pf\.subscribe\(_upd_\w+, true\)/g)).toHaveLength(2);
    expect(out).toMatch(/_pv_b\d+_0 = ctx\.props\.label\)/);
  });

  test('a name that only spells `props` is not a read of them', () => {
    const out = compile(
      '<p title=${{ props: 1 }.props}>${box.props}</p>${Card({ props: 1 })}',
      'const box = { props: 2 };',
    );
    expect(out).not.toContain('_pf');
  });

  test('a component that reads no prop in a binding declares nothing', () => {
    const out = compile('<p>${n()}</p>', 'const first = props.label;');
    expect(out).not.toContain('_pf');
  });
});
