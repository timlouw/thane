/**
 * A call that a template or a helper makes of something the file does not declare as a signal or a function is
 * compiled as what the build's type check says it is (template-scope.ts): a signal that stays the same one is
 * subscribed to by name, a function of the language reads no signal, and any other function, or a signal
 * reached through something that changes, makes the binding one that is followed as it runs. Without the type
 * check the syntax decides.
 *
 * Here a table from a callee's text to its kind stands for the type check. The real one runs in the browser
 * tests: e2e/tests/hardening.spec.ts ("signals and functions told apart by their types") and Findings 3 and 6
 * in e2e/tests/findings.spec.ts.
 */
import { describe, expect, test } from 'bun:test';
import type { CalleeKind } from '../../utils/callee-kinds.js';
import { transformDefineComponentSource } from './index.js';

const KINDS: Record<string, CalleeKind> = {
  'price': 'signal',
  'doubled': 'readonly-signal',
  'priceLabel': 'function',
  'isAdmin': 'function',
  'visible': 'function',
  'fmt': 'function',
  'store.price': 'signal',
  'store.open': 'signal',
  'store.items': 'signal',
  'store.cart.total': 'readonly-signal',
  'form.name': 'signal',
  'form?.name': 'signal',
  'form.validate': 'function',
  'props.format': 'function',
  'cart.total': 'function',
  'labels.join': 'builtin',
  'title.trim': 'builtin',
  'n().toFixed': 'builtin',
  'user().nick': 'signal',
  'owner.nick': 'signal',
  'todo.done': 'signal',
  'todo.title.trim': 'builtin',
  'todo.format': 'function',
  'found': 'signal',
  'given': 'signal',
  'call': 'function',
  'inner': 'function',
};

let fileId = 0;

/** What the type check answers: a table by text, or a function of the text and where it starts in the source */
type Kinds = Record<string, CalleeKind> | ((text: string, start: number, source: string) => CalleeKind);

/**
 * Compiles a component with `template` and `setup`; `kinds` is what the type check answers, null for none,
 * and `read` whether the check read the file
 */
const compile = (template: string, setup = '', kinds: Kinds | null = KINDS, read = true): string => {
  const source = `import { defineComponent, signal, html, when, repeat } from 'thane';
import { isActive } from 'thane/router';
import { price, doubled, priceLabel, untyped, labels, fmt, cart, isAdmin, visible } from './store.js';
import * as store from './store.js';
export const App = defineComponent(() => {
  const n = signal(1);
  const user = signal({ nick: signal('a') });
  const todos = signal([{ id: 1, done: signal(false), title: 'a', format: (x: number) => String(x) }]);
  const form = { name: signal('a'), validate: (x: number) => x > 0 };
  const title = ' a ';
  ${setup}
  return { template: html\`${template}\` };
});
`;
  const types = kinds && {
    has: () => read,
    mayBeMissing: () => false,
    reportedUncalled: () => false,
    referencesOf: () => undefined,
    mayBeFunction: () => false,
    runsGetter: () => false,
    kindAt: (_file: string, start: number, end: number, members: readonly string[] = []): CalleeKind => {
      const text = [source.slice(start, end), ...members].join('.');
      return typeof kinds === 'function' ? kinds(text, start, source) : (kinds[text] ?? 'unknown');
    },
  };
  const out = transformDefineComponentSource(
    source,
    `/virtual/signals-by-type-${fileId++}.ts`,
    undefined,
    types ? { types } : {},
  );
  if (out === null) throw new Error('not compiled');
  return out;
};

/** How often the compiled code makes a binding that is followed as it runs */
const tracked = (out: string): number => out.match(/__track\(/g)?.length ?? 0;

describe('a call without arguments of a name the file imports', () => {
  test('a signal and a computed are subscribed to by name, and a function is followed as it runs', () => {
    const out = compile('<p title=${priceLabel()}>${price()} ${doubled()} ${priceLabel()} ${price() + 1}</p>');
    expect(out).toContain("_subs.push(price.subscribe(v => { _b1.data = v ?? ''; }, true));");
    expect(out).toContain("_subs.push(doubled.subscribe(v => { _b2.data = v ?? ''; }, true));");
    expect(out).toContain(
      "_subs.push(__track(() => { if (_pv_b0_0 !== (_pv_b0_0 = priceLabel())) __at(_b0, 'title', _pv_b0_0); }));",
    );
    expect(out).toContain(
      "_subs.push(__track(() => { if (_pv_b3_1 !== (_pv_b3_1 = priceLabel())) _b3.data = (_pv_b3_1) ?? ''; }));",
    );
    expect(out).toContain('_subs.push(price.subscribe(_upd_b4_2, true));');
    expect(out).not.toContain('priceLabel.subscribe');
    expect(out).not.toContain('__THANE_DEV__');
  });

  test('a function as the condition of when() and as the list of repeat()', () => {
    const out = compile(
      '<div>${when(isAdmin(), html`<b>a</b>`)}<ul>${repeat(visible(), (v) => html`<li>${v}</li>`)}</ul></div>',
    );
    expect(out).toContain('__track(() => { _tv(!!(isAdmin())); })');
    expect(out).toContain('_subs.push(__track(() => { _items_b1(visible()); }));');
    expect(out).not.toMatch(/isAdmin\.subscribe|visible\.subscribe|_rsrc_/);
  });

  test('a name the type check does not know is read as a signal, which a development build checks', () => {
    const out = compile('<p>${untyped()} ${untyped() + 1}</p>');
    expect(out).toContain("_subs.push(untyped.subscribe(v => { _b0.data = v ?? ''; }, true));");
    expect(out).toContain('_subs.push(untyped.subscribe(_upd_b1_0, true));');
    expect(tracked(out)).toBe(0);
    // One check for the name, before anything is bound
    expect(out).toContain(
      "__b: (_ctx, _ns) => {\n  if ((typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) && untyped != null && typeof untyped.subscribe !== 'function') " +
        'throw new Error("[thane] `untyped()` in `App`\'s template is not a signal, so its binding cannot follow it. ' +
        'Give `untyped` a type the build can read, or write `computed(() => untyped())` and call that.");\n',
    );
    expect(out.match(/__THANE_DEV__/g)).toHaveLength(2);
  });

  test('a name is what its declaration says, also where a when() branch reads it under another name', () => {
    const out = compile(
      '<div>${when(found, (one) => html`<b>${one()}</b><i>${one() ? "x" : ""}</i>`)}</div>',
      'const found = todos().find((todo) => todo.id === 1)?.done;',
    );
    expect(out).toContain("found.subscribe(v => { _b1.data = v ?? ''; }, true),");
    expect(out).toMatch(/found\.subscribe\(_upd_b\d+_\d+, true\),/);
    expect(tracked(out)).toBe(0);
    expect(out).not.toContain('__THANE_DEV__');
  });

  test('a name of the setup hides the one the file imports', () => {
    // The import is a function, and the setup's own `priceLabel` is a signal
    const out = compile('<p>${priceLabel()}</p>', 'const priceLabel = n;', (text, start, source) =>
      text !== 'priceLabel' ? 'unknown' : start > source.indexOf('defineComponent(') ? 'signal' : 'function',
    );
    expect(out).toContain("_subs.push(priceLabel.subscribe(v => { _b0.data = v ?? ''; }, true));");
    expect(tracked(out)).toBe(0);
  });
});

describe('a call without arguments in a helper of the component', () => {
  test('a signal the file imports is followed by name, whichever branch reads it', () => {
    const out = compile(
      '<p>${total()} ${picked()}</p>',
      'const total = () => price() * 3; const picked = () => (store.open() ? store.price() : doubled());',
    );
    expect(out).toContain('_subs.push(price.subscribe(_upd_b0_0, true));');
    for (const name of ['store.open', 'store.price', 'doubled']) {
      expect(out).toContain(`_subs.push(${name}.subscribe(_upd_b1_1, true));`);
    }
    expect(tracked(out)).toBe(0);
  });

  test('a function, a name the type check does not know, and what the helper is given are followed as it runs', () => {
    const out = compile(
      '<p>${label()} ${any()} ${twice(n)} ${run(label)} ${nick()}</p>',
      [
        'const label = () => priceLabel();',
        'const any = () => untyped();',
        'const twice = (given: () => number) => given() * 2;',
        'const run = (call: () => string) => call();',
        'const nick = () => user().nick();',
      ].join(' '),
    );
    for (const call of ['label()', 'any()', 'twice(n)', 'run(label)', 'nick()']) {
      expect(out).toContain(` = ${call})) _b`);
    }
    expect(tracked(out)).toBe(5);
    expect(out).not.toContain('.subscribe(');
    expect(out).not.toContain('__THANE_DEV__');
  });

  test('a function the helper declares itself is read with it, and isActive is subscribed to', () => {
    const out = compile(
      '<p>${local()} ${active()}</p>',
      'const local = () => { const inner = () => n() + 1; return inner(); }; const active = () => (isActive("/x") ? "on" : "");',
    );
    expect(out).toContain('_subs.push(n.subscribe(_upd_b0_0, true));');
    expect(out).toContain('_subs.push(isActive.subscribe(_upd_b1_1, true));');
    expect(tracked(out)).toBe(0);
  });
});

describe('a call without arguments of a member', () => {
  test('a signal that stays the same one is subscribed to as it is written', () => {
    const out = compile(
      '<p class:on=${store.open()}>${store.price()} ${form.name()} ${store.cart.total()}</p>' +
        '<div>${when(store.open(), html`<i>o</i>`)}<ul>${repeat(store.items(), (v) => html`<li>${v}</li>`)}</ul></div>',
    );
    for (const name of ['store.open', 'store.price', 'form.name', 'store.cart.total']) {
      expect(out).toContain(`_subs.push(${name}.subscribe(_upd_b`);
    }
    expect(out).toMatch(/__bindIf\(_ws_b\d+, _we_b\d+, store\.open, `<i>o<\/i>`/);
    expect(out).toMatch(/const _rsrc_b\d+_0 = store\.items;/);
    expect(tracked(out)).toBe(0);
  });

  test('a member of what a when() branch is given is a member of the name the condition names', () => {
    const out = compile(
      '<div>${when(owner, (one) => html`<i>${one.nick()} ${one.nick() + "!"}</i>`)}</div>',
      'const owner = user();',
    );
    // In the branch, which is rendered while there is a value
    expect(out).toContain('owner.nick.subscribe(_upd_b1_0, true),');
    expect(out).toContain('owner.nick.subscribe(_upd_b2_1, true),');
    expect(tracked(out)).toBe(0);
  });

  test('a function is followed as it runs, and so is a signal reached through a value that changes', () => {
    const out = compile('<p>${cart.total()} ${user().nick()} ${form?.name()}</p>');
    for (const call of ['cart.total()', 'user().nick()', 'form?.name()']) {
      expect(out).toContain(` = ${call})) _b`);
    }
    expect(tracked(out)).toBe(3);
    expect(out).not.toContain('.subscribe(');
  });

  test('a prop typed as a function is followed as it runs, and any other prop is the signal it was', () => {
    const out = compile('<p>${props.format()} ${props.count()} ${shout()}</p>', 'const shout = () => props.format();');
    expect(out).toContain(' = props.format())) _b');
    expect(out).toContain(' = shout())) _b');
    expect(tracked(out)).toBe(2);
    expect(out.match(/\.subscribe\(/g)).toHaveLength(1);
    expect(out).toMatch(/_subs\.push\(props\.count\.subscribe\(_upd_b\d+_\d+, true\)\);/);
  });

  test('a function of the language reads no signal: the binding follows the signals around it alone', () => {
    const out = compile('<p>${labels.join()} ${title.trim()} ${n().toFixed() + title.trim()}</p>');
    expect(tracked(out)).toBe(0);
    expect(out.match(/\.subscribe\(/g)).toHaveLength(1);
    expect(out).toContain('_subs.push(n.subscribe(');
  });

  test("a signal in a row's item is followed in the row, with the item", () => {
    const out = compile(
      '<ul>${repeat(todos(), (todo) => html`<li class:done=${todo.done()}>${todo.title.trim()} ${todo.done() ? "x" : ""}</li>`, { key: "id" })}</ul>',
    );
    expect(out).toContain('const todo$ = __sig(todo);');
    expect(out).toContain("_cleanups.push(__track(() => { _s0.classList.toggle('done', !!(todo$().done())); }));");
    expect(out).toContain('_cleanups.push(__track(() => { _st0.data = (todo$().done() ? "x" : "") ?? \'\'; }));');
    // The text that calls a function of the language is the row's own write, as before
    expect(out).toContain(
      "update: (todo) => { if (_p0 !== (_p0 = todo.title.trim())) _c0.data = (_p0) ?? ''; todo$(todo); } };",
    );
  });
});

describe('a call with arguments', () => {
  test('a function of a value or of a row item is followed as it runs, and one of the language is not', () => {
    const out = compile(
      '<p>${form.validate(n())} ${labels.join(", ")} ${n().toFixed(2)}</p>' +
        '<ul>${repeat(todos(), (todo) => html`<li>${todo.id} ${todo.format(2)}</li>`, { key: "id" })}</ul>',
    );
    expect(out).toContain(' = form.validate(n()))) _b');
    expect(out).toContain("_cleanups.push(__track(() => { _st0.data = (todo$().format(2)) ?? ''; }));");
    expect(tracked(out)).toBe(2);
    expect(out).toMatch(/_subs\.push\(n\.subscribe\(_upd_b\d+_\d+, true\)\);/);
  });

  test('a signal that is written is not a function to follow', () => {
    const out = compile('<p>${price(n())}</p>');
    expect(tracked(out)).toBe(0);
    expect(out).toContain('_subs.push(n.subscribe(');
  });
});

describe('what the type check cannot place', () => {
  test('a member is followed as it runs, with or without arguments', () => {
    const out = compile('<p>${form.other()} ${rows.label()} ${rows.format(n())}</p>', 'const rows = todos();');
    for (const call of ['form.other()', 'rows.label()', 'rows.format(n())']) {
      expect(out).toContain(` = ${call})) _b`);
    }
    expect(tracked(out)).toBe(3);
    expect(out).not.toContain('.subscribe(');
    expect(out).not.toContain('__THANE_DEV__');
  });

  test('a name called with arguments is followed as it runs, and a module that is loaded is not a call to follow', () => {
    const out = compile(
      '<p>${untyped(n())} ${pick()}</p>',
      'const pick = () => { void import("./store.js"); return n(); };',
    );
    expect(out).toContain(' = untyped(n()))) _b');
    expect(tracked(out)).toBe(1);
    expect(out).toMatch(/_subs\.push\(n\.subscribe\(_upd_b\d+_\d+, true\)\);/);
  });

  test('a file the check did not read is compiled by its syntax', () => {
    const template = '<p>${price()} ${store.price()} ${form.name()} ${form.validate(n())}</p>';
    expect(compile(template, '', KINDS, false)).toBe(
      compile(template, '', null).replace(/signals-by-type-\d+/g, 'signals-by-type-x'),
    );
  });
});

describe('without a type check, the syntax decides', () => {
  test('a name is a signal in a template, checked in development, and followed as it runs in a helper', () => {
    const out = compile('<p>${price()} ${total()}</p>', 'const total = () => price() * 3;', null);
    expect(out).toContain("_subs.push(price.subscribe(v => { _b0.data = v ?? ''; }, true));");
    expect(out).toContain('price != null && typeof price.subscribe !== ');
    expect(out).toContain('_subs.push(__track(() => { if (_pv_b1_0 !== (_pv_b1_0 = total())) _b1.data');
  });

  test('a member of an import is followed as it runs, and a member of a value of the file is not followed', () => {
    const out = compile('<p>${store.price()} ${labels.join(", ")} ${form.name()} ${title.trim()}</p>', '', null);
    expect(out).toContain(' = store.price())) _b');
    expect(out).toContain(' = labels.join(", "))) _b');
    expect(tracked(out)).toBe(2);
    expect(out).not.toContain('.subscribe(');
  });

  test('an exported fragment checks its names too', () => {
    const source = `import { html } from 'thane';
import { untyped } from './store.js';
export const Badge = html\`<b>\${untyped()}</b>\`;
`;
    const out = transformDefineComponentSource(source, `/virtual/signals-by-type-${fileId++}.ts`);
    expect(out).toContain(
      "untyped != null && typeof untyped.subscribe !== 'function') throw new Error(\"[thane] `untyped()` in `Badge`'s",
    );
  });
});
