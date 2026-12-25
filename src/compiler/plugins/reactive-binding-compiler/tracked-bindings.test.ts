/**
 * A binding whose expression calls, with arguments, a function the compiler cannot read (one imported from
 * another module, a member of an imported object, a value the file makes, a function prop, or a helper of the
 * component that calls one) is followed as it runs: its update is given to the runtime's `__track`, and no
 * signal is subscribed to by name. Every other binding is compiled as before. The browser tests are in
 * e2e/tests/hardening.spec.ts ("bindings that call a function of another module") and
 * e2e/tests/findings.spec.ts (Finding 5).
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;

const compile = (template: string, setup = ''): string => {
  const source = `import { defineComponent, signal, html, when, repeat } from 'thane';
import { isActive, href } from 'thane/router';
import { fmt, over, few, label, tools } from './lib.js';
import * as ns from './ns.js';
import type { Shape } from './types.js';
import { Card } from './card.js';
const names = ['a', 'b'];
export const App = defineComponent<{ format: (n: number) => string }>(({ props }) => {
  const n = signal(1);
  const items = signal([{ id: 1, n: 1, name: 'a' }]);
  const rows = signal([signal({ id: 1, n: 1 })]);
  const total = (x: number) => x * n();
  ${setup}
  return { template: html\`${template}\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/tracked-bindings-${fileId++}.ts`, {
    components: new Map([['Card', { selector: 'x-card' }]]) as never,
    fragments: new Map(),
  });
  if (out === null) throw new Error('not compiled');
  return out;
};

/** The helpers the compiled file imports from thane/runtime */
const helpers = (out: string): string[] =>
  (/import \{([^}]*)\} from 'thane\/runtime'/.exec(out)?.[1] ?? '').split(',').map((name) => name.trim());

describe('a binding that calls a function the compiler cannot read', () => {
  test('a text, an attribute, a style and a class: the update is a tracked function, and nothing is subscribed to', () => {
    const out = compile('<p title=${fmt(n())} style="width: ${fmt(n())}px" class="a ${fmt(1)}">${fmt(n())}</p>');
    expect(out).toContain(
      "_subs.push(__track(() => { if (_pv_b0_0 !== (_pv_b0_0 = fmt(n()))) __at(_b0, 'title', _pv_b0_0); }));",
    );
    expect(out).toContain("(_pv_b0_1 = `${fmt(n())}px`)) _b0.style.setProperty('width', _pv_b0_1); }));");
    expect(out).toContain('_subs.push(__track(() => { if (_pv_b0_2 !== (_pv_b0_2 = `a ${fmt(1)}`)) _b0.className');
    expect(out).toContain(
      "_subs.push(__track(() => { if (_pv_b1_3 !== (_pv_b1_3 = fmt(n()))) _b1.data = (_pv_b1_3) ?? ''; }));",
    );
    expect(out).not.toMatch(/\.subscribe\(|_upd_/);
    expect(helpers(out)).toEqual(['__registerComponentLean', '__track', '__at', '__T']);
  });

  test('what counts: a member of an imported object, a value the file makes, a function prop, a helper that calls one', () => {
    const out = compile(
      '<p>${tools.label("t")} ${ns.fmt(n())} ${t("x")} ${tr("y")} ${props.format(n())} ${doubled(n())} ${twice(n())}</p>',
      'const t = makeT(); const { tr } = ns; const doubled = (x: number) => fmt(x * 2); const twice = (x: number) => doubled(x);',
    );
    for (const call of [
      'tools.label("t")',
      'ns.fmt(n())',
      't("x")',
      'tr("y")',
      'props.format(n())',
      'doubled(n())',
      'twice(n())',
    ]) {
      expect(out).toContain(` = ${call})) _b`);
    }
    expect(out.match(/__track\(/g)).toHaveLength(7);
    expect(out).not.toContain('.subscribe(');
  });

  test('what does not: no arguments, a global, a method of a value, a helper over local signals, thane’s own', () => {
    const out = compile(
      '<p>${label()} ${String(n())} ${Math.max(n(), 1)} ${n().toFixed(2)} ${names.join(", ")} ${total(n())} ${safe(String)} ${isActive("/x")} ${href("/a")}</p>',
      'const safe = (fmt: (n: number) => string) => fmt(1);',
    );
    expect(out).not.toContain('__track');
    expect(out).toContain('label.subscribe(');
    expect(out).toContain('isActive.subscribe(');
    // Neighbours that read `n` share a function and its subscription
    expect(out.match(/n\.subscribe\(/g)).toHaveLength(2);
  });

  test('a handler is not a binding: it is compiled as before', () => {
    const out = compile('<button @click=${() => fmt(n())}>x</button>');
    expect(out).not.toContain('__track');
  });

  test('a prop of a child is followed as it runs, into a signal of the parent that the child reads', () => {
    const out = compile('<button @click=${() => fmt(n())}>x</button>${Card({ label: fmt(n()) })}');
    expect(out).toContain('const _lv0_0 = __sig(), _lt0_0 = __track(() => { _lv0_0(fmt(n())); });');
    expect(out).toContain('Card.__f(_ns[1], { get label() { return _lv0_0(); }, [__pk]: _lv0_0 })');
    expect(out.match(/__track\(/g)).toHaveLength(1);
  });
});

describe('a directive whose expression is followed as it runs', () => {
  test('when() with one template: a signal holds the condition, written by a tracked function', () => {
    const out = compile('<div>${when(over(n()), html`<b>${fmt(n())}</b>`)}</div>');
    expect(out).toContain(
      '_subs.push(((_tv) => { const _te = [__track(() => { _tv(!!(over(n()))); }), __bindIf(_ws_b0, _we_b0, [_tv], _tv, `<b><!----> <!----></b>`, (_c, _subs) => {',
    );
    expect(out).toContain('})]; return () => { for (const _end of _te) _end(); }; })(__sig()));');
    // The branch's own text is tracked in the branch's cleanups
    expect(out).toMatch(/_subs\.push\(__track\(\(\) => \{ if \(_pv_b1_0 !== \(_pv_b1_0 = fmt\(n\(\)\)\)\) _b1\.data/);
    expect(out).not.toContain('.subscribe(');
  });

  test('when() with two templates: both blocks are bound on that signal', () => {
    const out = compile('<div>${when(over(n()), html`<b>y</b>`, html`<i>n</i>`)}</div>');
    expect(out).toContain('__track(() => { _tv(!!(over(n()))); })');
    expect(out).toContain('__bindIf(_ws_b0, _wm_b0, [_tv], _tv, `<b>y</b>`, () => {})');
    expect(out).toContain('__bindIf(_wm_b0, _we_b0, [_tv], () => !_tv(), `<i>n</i>`, () => {})');
  });

  test("repeat(): a signal holds the list, and the rows' shared update is kept", () => {
    const out = compile('<ul>${repeat(few(items()), (item) => html`<li>${item.name}</li>`, { key: "id" })}</ul>');
    expect(out).toContain('const _items_b0 = __sig([]);');
    expect(out).toContain('_subs.push(__track(() => { _items_b0(few(items())); }));');
    expect(out).toContain('_sh_b0(_items_b0());');
    expect(out).toContain('_subs.push(_items_b0.subscribe(_sh_b0, true));');
    expect(out).not.toContain('items.subscribe(');
    expect(out).toContain('__batchRows(');
  });
});

describe('a tracked binding in a row', () => {
  test("reads the item and the index through the row's signals, which the row's update writes", () => {
    const out = compile(
      '<ul>${repeat(items(), (item, i) => html`<li title=${fmt(item.n)} class="r ${fmt(i)}">${item.id}: ${fmt(item.n)} <b>${fmt(2)}</b></li>`, { key: "id" })}</ul>',
    );
    expect(out).toContain('const item$ = __sig(item);');
    expect(out).toContain('const i$ = __sig(i);');
    expect(out).toContain("_cleanups.push(__track(() => { __at(_s0, 'title', fmt(item$().n)); }));");
    expect(out).toContain('_cleanups.push(__track(() => { _s1.className = `r ${fmt(i$())}`; }));');
    expect(out).toContain("_cleanups.push(__track(() => { _st0.data = (fmt(item$().n)) ?? ''; }));");
    expect(out).toContain("_cleanups.push(__track(() => { _st1.data = (fmt(2)) ?? ''; }));");
    // The text of the key alone is written once: a row keeps its key
    expect(out).toContain("_ck0.data = item.id ?? '';");
    expect(out).toContain('update: (item, i) => { item$(item); i$(i); }, cleanups: _cleanups };');
  });

  test('an item that is a signal: the value is read from the signal the row keeps for it', () => {
    const out = compile('<ul>${repeat(rows(), (row) => html`<li>${fmt(row().n)}</li>`)}</ul>');
    expect(out).toContain("_cleanups.push(__track(() => { _st0.data = (fmt(row$v().n)) ?? ''; }));");
    expect(out).toContain('let _unfollow = row.subscribe?.(_follow, true);');
  });

  test("a method of the row's item is not followed: the row is compiled as before", () => {
    const out = compile('<ul>${repeat(items(), (item) => html`<li>${item.name.padStart(3)} ${item.name}</li>`)}</ul>');
    expect(out).not.toContain('__track');
    expect(out).toContain('__batchRows(');
  });
});
