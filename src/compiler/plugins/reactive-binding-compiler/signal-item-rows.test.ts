/**
 * A row whose own bindings call the item (`row().name`: the item is a signal, the Signal<Signal<T>[]>
 * pattern) follows the item: it subscribes its update to the item, unsubscribes in its cleanups, and moves
 * the subscription when the list gives the row another item. What the row nests (a when(), an inner
 * list, a child in either) reads the item's value from a signal of the row, `row$v`, which that update
 * writes. A row that never calls its item is compiled as before. The browser tests are in
 * e2e/tests/hardening.spec.ts ("rows whose items are signals, bound in the row itself").
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;
const NAMES = { components: new Map([['Card', { selector: 'x-card' }]]), fragments: new Map() };

const compile = (list: string): string => {
  const source = `import { defineComponent, signal, html, when, repeat } from 'thane';
export const App = defineComponent(() => {
  const rows = signal([signal({ id: 1, on: true, name: 'a', tags: ['t'] })]);
  const plain = signal([{ id: 1, on: true, name: 'a', label: () => 'a' }]);
  const count = signal(0);
  const pick = (x: unknown) => x;
  return { template: html\`<ul>\${repeat(${list})}</ul>\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/signal-item-rows-${fileId++}.ts`, NAMES);
  if (out === null) throw new Error('not compiled');
  return out;
};

describe('a row whose bindings call the item', () => {
  const out = compile(
    'rows(), (row) => html`<li class=${row().on ? "on" : ""} title=${row().name}><b>${row().name}</b> #${row().id}</li>`, { key: (row) => row().id }',
  );

  test('subscribes one function, which writes what the bindings show now, to the item', () => {
    expect(out).toContain(
      'const _follow = () => { if (_p0 !== (_p0 = row().on ? "on" : "")) _el.className = _p0; ' +
        "if (_p1 !== (_p1 = row().name)) __at(_el, 'title', _p1); " +
        "if (_p2 !== (_p2 = row().name)) (_t0 ??= _e1.firstChild) ? (_t0.nodeValue = _p2 ?? '') : (_e1.textContent = _p2 ?? ''); " +
        "if (_p3 !== (_p3 = row().id)) _c0.data = (_p3) ?? ''; };",
    );
    expect(out).toContain('let _unfollow = row.subscribe?.(_follow, true);');
  });

  test("unsubscribes in the row's cleanups", () => {
    expect(out).toMatch(
      /const _cleanups = \[\];\s+const _follow = [^\n]+\n\s+let _unfollow = [^\n]+\n\s+_cleanups\.push\(\(\) => _unfollow\?\.\(\)\);\s+return \{ el: _el, value: row, key: [^\n]+, cleanups: _cleanups \};/,
    );
  });

  test('moves the subscription when the row is given another item, and writes what that one holds', () => {
    expect(out).toContain(
      'update: (_it) => { if (row !== _it) { _unfollow?.(); _unfollow = _it.subscribe?.(_follow, true); } row = _it; _follow(); }, cleanups: _cleanups };',
    );
  });

  test('is not one of the rows that share an update', () => {
    expect(out).not.toMatch(/_bind_b\d+|_update_b\d+|__batchRows/);
  });
});

describe('what else a row that follows its item holds', () => {
  test('the index: the update assigns it before the bindings are written', () => {
    const out = compile('rows(), (row, i) => html`<li>${i}: ${row().name}</li>`');
    expect(out).toContain(
      'update: (_it, _ix) => { if (row !== _it) { _unfollow?.(); _unfollow = _it.subscribe?.(_follow, true); } row = _it; i = _ix; _follow(); }, cleanups: _cleanups };',
    );
    expect(out).toMatch(/\(_, i\) => i, true\);/);
  });

  test('a binding beside another signal: that subscription stays, and the item is followed too', () => {
    const out = compile('rows(), (row) => html`<li>${row().name + count()}</li>`, { key: (row) => row().id }');
    expect(out).toContain(
      "_cleanups.push(count.subscribe(() => { if (_p0 !== (_p0 = row().name + count())) _el.textContent = (_p0) ?? ''; }, true));",
    );
    expect(out).toContain(
      "const _follow = () => { if (_p0 !== (_p0 = row().name + count())) _el.textContent = (_p0) ?? ''; };",
    );
  });

  test('a when() on the item and a handler: they read the item the row has now', () => {
    const out = compile(
      'rows(), (row) => html`<li @click.self=${() => pick(row().id)}>${when(row().on, html`<b>x</b>`)}${row().name}</li>`, { key: (row) => row().id }',
    );
    expect(out).toContain('let _unfollow = row.subscribe?.(_follow, true);');
    expect(out).toMatch(
      /update: \(_it\) => \{ if \(row !== _it\) \{ [^}]+ \} row = _it; _follow\(\); \}, cleanups: _cleanups \};/,
    );
  });

  // A prop that reads a signal is live (see child-props.ts): it reads the item's value from the row's signal,
  // which the row writes as it follows the item, and the child is not mounted again
  test('a child in the row whose props call the item: the prop reads the value the row holds of the item', () => {
    const out = compile('rows(), (row) => html`<li>${Card({ label: row().name })}</li>`, { key: (row) => row().id }');
    expect(out).toContain('const row$v = __sig(row());');
    expect(out).toContain('const _lv0_0 = __sig(), _lt0_0 = __track(() => { _lv0_0(row$v().name); });');
    expect(out).toContain('const _follow = () => { row$v(row()); };');
    expect(out).toContain(
      'row = _it; _follow(); }, cleanups: [_lt0_0, Card.__f(_cm0, { get label() { return _lv0_0(); }, [__pk]: _lv0_0 }), () => _unfollow?.()] };',
    );
  });

  test('a row that is a child whose props call the item', () => {
    const out = compile('rows(), (row) => Card({ label: row().name }), { key: (row) => row().id }');
    expect(out).toContain('const row$v = __sig(row());');
    expect(out).toContain('const _lv_b0_0 = __sig(), _lt_b0_0 = __track(() => { _lv_b0_0(row$v().name); });');
    expect(out).toContain('const _follow = () => { row$v(row()); };');
    expect(out).toContain(
      'update: (_it) => { if (row !== _it) { _unfollow?.(); _unfollow = _it.subscribe?.(_follow, true); } row = _it; _follow(); }, cleanups: [_lt_b0_0, Card.__f(_el, { get label() { return _lv_b0_0(); }, [__pk]: _lv_b0_0 }), () => _unfollow?.()] };',
    );
  });

  test("an item under a name the compiler keeps for itself is followed under the row factory's name for it", () => {
    const out = compile('rows(), (_row) => html`<li>${_row().name}</li>`, { key: (_row) => _row().id }');
    expect(out).toContain('let _unfollow = _item.subscribe?.(_follow, true);');
    expect(out).toContain(
      'update: (_it) => { if (_item !== _it) { _unfollow?.(); _unfollow = _it.subscribe?.(_follow, true); } _item = _it; _follow(); }, cleanups: _cleanups };',
    );
  });
});

describe('what a row nests reads the value of the item the row has now', () => {
  const FOLLOWS = 'const _follow = () => { row$v(row()); };';
  const MOVES =
    'update: (_it) => { if (row !== _it) { _unfollow?.(); _unfollow = _it.subscribe?.(_follow, true); } row = _it; _follow(); }, cleanups: _cleanups };';

  test("a when() in the row's element: its condition reads the row signal that holds the value", () => {
    const out = compile(
      'rows(), (row) => html`<li>${when(row().on, html`<b>x</b>`)}</li>`, { key: (row) => row().id }',
    );
    expect(out).toContain('const row$v = __sig(row());');
    expect(out).toMatch(/__bindIf\(\w+, \w+, \[row\$v\], \(\) => row\$v\(\)\.on,/);
    expect(out).toContain(FOLLOWS);
    expect(out).toContain('let _unfollow = row.subscribe?.(_follow, true);');
    expect(out).toContain(MOVES);
    // Nothing subscribes to the item but the row
    expect(out.match(/\brow\.subscribe/g)).toHaveLength(1);
    expect(out).not.toContain('row$ = ');
  });

  test('both branches of a when() and what they bind', () => {
    const out = compile(
      'rows(), (row) => html`<li>${when(row().on, html`<b>${row().name}</b>`, html`<i>${row().id}</i>`)}</li>`',
    );
    expect(out).toMatch(/__bindIf\(\w+, \w+, \[row\$v\], \(\) => row\$v\(\)\.on,/);
    expect(out).toMatch(/__bindIf\(\w+, \w+, \[row\$v\], \(\) => !\(row\$v\(\)\.on\),/);
    expect(out).toMatch(/_pv_b\d+_0 = row\$v\(\)\.name\)/);
    expect(out).toMatch(/_pv_b\d+_0 = row\$v\(\)\.id\)/);
    expect(out.match(/row\$v\.subscribe\(_upd_b\d+_0, true\)/g)).toHaveLength(2);
    expect(out).toContain(FOLLOWS);
  });

  test('an inner list over the value, and its rows', () => {
    const out = compile(
      'rows(), (row) => html`<li><ol>${repeat(row().tags, (tag) => html`<li>${row().name}/${tag}</li>`)}</ol></li>`',
    );
    expect(out).toMatch(/const _up_b\d+ = \(\) => _sh_b\d+\(row\$v\(\)\.tags\);/);
    expect(out).toMatch(/_cleanups\.push\(row\$v\.subscribe\(_up_b\d+, true\)\);/);
    expect(out).toMatch(
      /_cleanups\.push\(row\$v\.subscribe\(\(\) => \{ \w+\.data = \(row\$v\(\)\.name\) \?\? ''; \}, true\)\);/,
    );
    expect(out).toContain(FOLLOWS);
    // The inner rows follow nothing: `tag` is not called
    expect(out.match(/_unfollow = /g)).toHaveLength(2);
  });

  test("a child in a branch, and one in an inner list's row: their props read the value the row holds", () => {
    const inBranch = compile('rows(), (row) => html`<li>${when(row().on, html`${Card({ label: row().name })}`)}</li>`');
    expect(inBranch).toContain('__track(() => { _lv0_0(row$v().name); })');
    expect(inBranch).toContain(FOLLOWS);
    const inInnerRow = compile(
      'rows(), (row) => html`<li><ol>${repeat(row().tags, (tag) => html`<li>${Card({ label: row().name + tag })}</li>`)}</ol></li>`',
    );
    expect(inInnerRow).toContain('const tag$ = __sig(tag);');
    expect(inInnerRow).toContain('__track(() => { _lv0_0(row$v().name + tag$()); })');
    expect(inInnerRow).toContain('value: tag, key: _idx, update: (tag) => { tag$(tag); }, cleanups: [_lt0_0, ');
    const innerRow = compile(
      'rows(), (row) => html`<li><ol>${repeat(row().tags, (tag) => Card({ label: row().name + tag }))}</ol></li>`',
    );
    expect(innerRow).toMatch(/__track\(\(\) => \{ _lv_b\d+_0\(row\$v\(\)\.name \+ tag\$\(\)\); \}\)/);
    expect(innerRow).toContain('value: tag, key: _idx, update: (tag) => { tag$(tag); }, cleanups: [_lt_b');
  });

  test('a handler in a branch that writes the item: the item itself is a second signal of the row', () => {
    const out = compile(
      'rows(), (row) => html`<li>${when(row().on, html`<b @click=${() => row({ ...row(), on: false })}>x</b>`)}</li>`',
    );
    expect(out).toContain('const row$v = __sig(row());');
    expect(out).toContain('const row$ = __sig(row);');
    expect(out).toContain("addEventListener('click', () => row$()({ ...row$v(), on: false }));");
    expect(out).toContain('const _follow = () => { row$v(row()); row$(row); };');
  });

  test('the item passed on in a branch is the item itself, and nothing is followed for it', () => {
    const out = compile('rows(), (row) => html`<li>${when(count(), html`${Card({ item: row })}`)}</li>`');
    expect(out).toContain('const row$ = __sig(row);');
    expect(out).toMatch(/row\$\.subscribe\(\(\) => _cd\d+\.u\(\{ item: row \}\), true\)/);
    expect(out).not.toMatch(/row\$v|_follow/);
  });

  test('an item that is an object has no value signal', () => {
    const out = compile('plain(), (row) => html`<li>${when(row.on, html`<b>${row.name}</b>`)}</li>`, { key: "id" }');
    expect(out).toMatch(/__bindIf\(\w+, \w+, \[row\$\], \(\) => row\$\(\)\.on,/);
    expect(out).not.toMatch(/row\$v|_follow/);
  });
});

describe('a row that never calls its item is compiled as before', () => {
  const notFollowed = (list: string): string => {
    const out = compile(list);
    expect(out).not.toMatch(/_follow|_unfollow/);
    return out;
  };

  test('an item that is an object: the rows share an update and own no cleanups', () => {
    const out = notFollowed('plain(), (row) => html`<li class=${row.on ? "on" : ""}>${row.name}</li>`, { key: "id" }');
    expect(out).toMatch(/__batchRows\(_tc_b\d+, _bind_b\d+\), 'id'\);/);
    expect(out).toMatch(/value: row, key: row\.id, update: _update_b\d+,/);
    expect(out).not.toContain('cleanups');
  });

  test('a method of the item is not the item', () => {
    const out = notFollowed('plain(), (row) => html`<li>${row.label()}</li>`, { key: "id" }');
    expect(out).toMatch(/_update_b\d+ = \(row, _idx, _m\) =>/);
  });

  test('a handler that calls the item reads it when it runs', () => {
    notFollowed(
      'rows(), (row) => html`<li @click=${() => pick(row().id)}>${count()}</li>`, { key: (row) => row().id }',
    );
  });

  test('a child that is given the item itself reads it in its own template', () => {
    notFollowed('rows(), (row) => Card({ item: row }), { key: (row) => row().id }');
    notFollowed('rows(), (row) => html`<li>${Card({ item: row })}</li>`, { key: (row) => row().id }');
  });

  test('a method of the item called in a branch is not a read of the item', () => {
    const out = notFollowed('plain(), (row) => html`<li>${when(count(), html`<b>${row.label()}</b>`)}</li>`');
    expect(out).toContain('row$().label()');
    expect(out).not.toContain('row$v');
  });
});
