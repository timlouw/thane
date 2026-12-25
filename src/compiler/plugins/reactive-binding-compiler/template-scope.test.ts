/**
 * A template call resolved in the component's scope: a function of the component is not a signal, and the
 * binding follows the signals its body reads; a helper called with arguments is followed on its body's
 * signals too; an unknown name is still read as a signal. And the state of an action the file declares,
 * `save.pending()` and `save.error()`, is the action's signals where no type check says so.
 */
import { describe, expect, test } from 'bun:test';
import { buildAndReadJs } from '../../testing/build-project.js';
import { transformDefineComponentSource } from './index.js';

const app = (setup: string, markup: string, imports = ''): string => `
import { defineComponent, signal, computed, linked, html, mount } from 'thane';
${imports}
export const App = defineComponent(({ props }) => {
${setup}
  return { template: html\`${markup}\` };
});
mount(App);
`;

/** The compiled binding function of the component */
const bindings = async (setup: string, markup: string, extraFiles?: Record<string, string>, imports = '') => {
  const js = await buildAndReadJs(app(setup, markup, imports), {
    config: { strictTypeCheck: false },
    ...(extraFiles && { extraFiles }),
  });
  const at = js.indexOf('__b:');
  return js.slice(at, js.indexOf('return () =>', at));
};

describe('template calls resolved in the component scope', () => {
  test('a plain function of the component renders once; it is not read as a signal', async () => {
    const js = await bindings("  const label = () => 'Label';", '<b>${label()}</b>');
    expect(js).not.toContain('label.subscribe');
    expect(js).toContain('label()');
  });

  test('a function that reads signals is followed on each of them, in text and attributes', async () => {
    const js = await bindings(
      '  const price = signal(1);\n  const qty = signal(2);\n  const total = () => price() * qty();',
      '<i title=${total()}>${total()}</i>',
    );
    expect(js).not.toContain('total.subscribe');
    expect(js.match(/price\.subscribe/g)).toHaveLength(2);
    expect(js.match(/qty\.subscribe/g)).toHaveLength(2);
  });

  test("a helper called with arguments is followed on its arguments' signals and its own", async () => {
    const js = await bindings(
      "  const amount = signal(1);\n  const currency = signal('EUR');\n  const format = (n: number) => n.toFixed(2) + ' ' + currency();",
      '<p>${format(amount())}</p>',
    );
    expect(js).toContain('amount.subscribe');
    expect(js).toContain('currency.subscribe');
  });

  test('functions calling functions, a function declaration, a computed, and a prop signal', async () => {
    const js = await bindings(
      [
        '  const a = signal(1);',
        '  const doubled = computed(() => a() * 2);',
        '  function base() { return doubled() + props.offset(); }',
        '  const shown = () => base() + 1;',
      ].join('\n'),
      '<p>${shown()}</p>',
    );
    expect(js).toContain('doubled.subscribe');
    expect(js).toContain('props.offset.subscribe');
    expect(js).not.toContain('shown.subscribe');
    expect(js).not.toContain('base.subscribe');
  });

  test('a linked signal is followed as a signal: bound to a field, read in text, and read by a function', async () => {
    const js = await bindings(
      [
        "  const user = signal({ name: 'ada' });",
        '  const name = linked(() => user().name);',
        '  const shout = () => name().toUpperCase();',
      ].join('\n'),
      '<input bind:value=${name} /><p>${name()}</p><b>${shout()}</b>',
    );
    // One subscription for the field and the text, one for the function's text; what is typed writes it
    expect(js.match(/name\.subscribe/g)).toHaveLength(2);
    expect(js).toContain('.value = name()');
    expect(js).toContain('name(_e.target.value)');
    expect(js).not.toContain('shout.subscribe');
    expect(js).not.toContain('user.subscribe');
  });

  test('a name a function declares for itself hides the component’s, and recursion ends', async () => {
    const js = await bindings(
      [
        '  const price = signal(1);',
        '  const echo = (price: number) => price;',
        '  const ping = (n: number): number => (n > 0 ? pong(n - 1) : price());',
        '  const pong = (n: number): number => ping(n);',
      ].join('\n'),
      '<p>${echo(1)}</p><b>${ping(3)}</b>',
    );
    expect(js.match(/price\.subscribe/g)).toHaveLength(1);
  });

  test('a function as the list of repeat() is followed on the signals it reads, and not as a signal', async () => {
    const js = await bindings(
      '  const all = signal([1, 2, 3]);\n  const max = signal(2);\n  const rows = () => all().filter((n) => n <= max());',
      '<ul>${repeat(rows(), (n) => html`<li>${n}</li>`)}</ul>',
      undefined,
      "import { repeat } from 'thane';",
    );
    expect(js).not.toMatch(/= rows;/);
    expect(js).toMatch(/_subs\.push\(all\.subscribe\(_up_b\d+, true\)\);/);
    expect(js).toMatch(/_subs\.push\(max\.subscribe\(_up_b\d+, true\)\);/);
  });

  test('a function that reads the state of an async computed gives the list that state to follow', async () => {
    const js = await bindings(
      '  const list = computed(async () => [1, 2]);\n  const rows = () => (list.loading() || list.error() ? [] : (list() ?? []));',
      '<ul>${repeat(rows(), (n) => html`<li>${n}</li>`)}</ul>',
      undefined,
      "import { repeat } from 'thane';",
    );
    expect(js).not.toMatch(/= rows;/);
    for (const source of ['list.loading', 'list.error', 'list']) {
      expect(js).toContain(`_subs.push(${source}.subscribe(_up_b0, true));`);
    }
  });

  test('an imported name, or a local value that is not a function, is still read as a signal', async () => {
    const js = await bindings(
      '  const fromStore = store.count;',
      '<p>${count()}</p><b>${fromStore()}</b>',
      {
        'src/store.ts':
          "import { signal } from 'thane';\nexport const count = signal(0);\nexport const store = { count };\n",
      },
      "import { count, store } from './store.js';",
    );
    expect(js).toContain('count.subscribe');
    expect(js).toContain('fromStore.subscribe');
  });
});

describe('the state of an action the file declares, without a type check', () => {
  let fileId = 0;
  const compile = (declared: string, markup: string): string => {
    const source = `import { action, defineComponent, html } from 'thane';
export const App = defineComponent(() => {
${declared}
  return html\`${markup}\`;
});
`;
    const out = transformDefineComponentSource(source, `/virtual/action-state-${fileId++}.ts`);
    if (out === null) throw new Error('not compiled');
    return out;
  };
  const MARKUP = '<button disabled=${save.pending()}>Save</button><p>${String(save.error())}</p>';

  test('`pending()` and `error()` are followed: they are the action’s signals', () => {
    const out = compile('  const save = action(async () => {});', MARKUP);
    expect(out).toContain('save.pending.subscribe(');
    expect(out).toContain('save.error.subscribe(');
  });

  test('a name that is declared as something else is no action', () => {
    const out = compile('  const save = { pending: () => false, error: () => undefined };', MARKUP);
    expect(out).not.toContain('save.pending.subscribe(');
    expect(out).not.toContain('save.error.subscribe(');
  });
});
