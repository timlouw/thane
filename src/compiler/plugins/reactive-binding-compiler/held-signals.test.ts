/**
 * A binding's first write is left out when the template holds the value and the signal still holds it as the
 * bindings start (held-signals.ts). Each case is a setup and a template; what is asserted is whether the
 * compiled binding code writes the signal's value as it starts.
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;

interface Case {
  /** Statements before the component */
  module?: string;
  /** The setup's statements */
  setup: string;
  /** The template's markup */
  markup: string;
  /** More properties of the returned object */
  more?: string;
  /** Compile as `thane dev` does */
  hot?: boolean;
}

const compile = ({ module = '', setup, markup, more = '', hot = false }: Case): string => {
  const source = `import { defineComponent, signal, computed, effect, html, when, repeat } from 'thane';
${module}
export const Probe = defineComponent('held-signals', () => {
${setup}
  return { template: html\`${markup}\`,${more} };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/held-${fileId++}.ts`, undefined, {
    hotModule: hot ? 'src/held.ts' : undefined,
  });
  if (out === null) throw new Error('not compiled');
  return out;
};

/** Whether the binding code writes `count`'s value into its text as it starts */
const writesFirst = (js: string, name = 'count'): boolean => new RegExp(`\\.data = ${name}\\(\\) \\?\\? ''`).test(js);
const subscribes = (js: string, name = 'count'): boolean => js.includes(`${name}.subscribe(v => {`);

const TEXT = '<p>${count()}</p>';
const CLICK = '<button @click=${inc}>${count()}</button>';
const INC = '  const inc = () => count(count() + 1);';
const COUNT = '  const count = signal(0);';

describe('the first write is left out: the template holds the value and nothing wrote the signal', () => {
  const held = (name: string, c: Case): void =>
    test(name, () => {
      const js = compile(c);
      expect(writesFirst(js)).toBe(false);
      expect(subscribes(js)).toBe(true);
      expect(js).toContain('<!---->0<!---->');
    });

  held('a signal nothing writes', { setup: COUNT, markup: TEXT });
  held('written by a handler the template names', { setup: `${COUNT}\n${INC}`, markup: CLICK });
  held('written by a handler written in the template', {
    setup: COUNT,
    markup: '<button @click=${() => count(count() + 1)}>${count()}</button><i @click=${count(0)}>reset</i>',
  });
  held('written by a function declaration the template names', {
    setup: `${COUNT}\n  function inc() {\n    count(count() + 1);\n  }`,
    markup: CLICK,
  });
  held('written by a function that only such a function calls, and by one that calls itself', {
    setup: `${COUNT}\n  const add = (n: number) => {\n    if (n > 0) add(n - 1);\n    count(count() + 1);\n  };\n  const inc = () => add(2);`,
    markup: CLICK,
  });
  held('read by the setup: in a computed, in an effect, into a variable', {
    setup: `${COUNT}\n  const double = computed(() => count() * 2);\n  effect(() => console.log(count()));\n  const first = count();`,
    markup: '<p>${count()}</p><i>${double()}</i><b>${String(first).length}</b>',
  });
  held('written by onMount, a function of the returned object', {
    setup: COUNT,
    markup: TEXT,
    more: ' onMount: () => { count(5); },',
  });
  held('written by onMount, written as a method', { setup: COUNT, markup: TEXT, more: ' onMount() { count(5); },' });
  held('written by onMount and onDestroy, each a function of the setup named there', {
    setup: `${COUNT}\n  const onMount = () => count(5);\n  const stop = () => count(0);`,
    markup: TEXT,
    more: ' onMount, onDestroy: stop,',
  });
  held('the signal itself in the template: a two-way binding', {
    setup: COUNT,
    markup: '<input bind:value=${count} /><p>${count()}</p>',
  });

  test('a setup that returns its template alone', () => {
    const source = `import { defineComponent, signal, html } from 'thane';
export const Probe = defineComponent('held-signals', () => {
  const count = signal(0);
  const inc = () => count(count() + 1);
  return html\`<button @click=\${inc}>\${count()}</button>\`;
});
`;
    const js = transformDefineComponentSource(source, `/virtual/held-${fileId++}.ts`)!;
    expect(writesFirst(js)).toBe(false);
    expect(subscribes(js)).toBe(true);
  });

  test('an attribute that stays in the markup, and class', () => {
    const js = compile({
      setup: "  const label = signal('first');\n  const look = signal('a b');",
      markup: '<p title=${label()} data-l="${label()}" class=${look()}>x</p>',
    });
    expect(js).toContain('<p title="first" data-l="first" class="a b">x</p>');
    expect(js).not.toMatch(/__at\(\w+, '(title|data-l)', label\(\)\)/);
    expect(js).not.toMatch(/\.className = look\(\)/);
    expect(js).toMatch(/__at\(\w+, 'title', v\)/);
    expect(js).toMatch(/\.className = \(v\) \?\? ''/);
  });

  test('each signal is judged alone: one held beside one written', () => {
    const js = compile({
      setup: `${COUNT}\n  const other = signal(1);\n  other(2);`,
      markup: '<p>${count()}</p><i>${other()}</i>',
    });
    expect(writesFirst(js)).toBe(false);
    expect(writesFirst(js, 'other')).toBe(true);
  });
});

describe('the first write stays: the signal may have changed, or the template does not hold the value', () => {
  const written = (name: string, c: Case, signal = 'count'): void =>
    test(name, () => {
      const js = compile(c);
      expect(writesFirst(js, signal)).toBe(true);
      expect(subscribes(js, signal)).toBe(true);
    });

  written('written by the setup', { setup: `${COUNT}\n  count(1);`, markup: TEXT });
  written('written in an effect', {
    setup: `${COUNT}\n  const other = signal(1);\n  effect(() => count(other() + 1));`,
    markup: TEXT,
  });
  written('written in a callback the setup hands on', {
    setup: `${COUNT}\n  setTimeout(() => count(1));`,
    markup: TEXT,
  });
  written('written by a handler the setup also calls', { setup: `${COUNT}\n${INC}\n  inc();`, markup: CLICK });
  written('written by a handler the setup also hands on', {
    setup: `${COUNT}\n${INC}\n  window.addEventListener('focus', inc);`,
    markup: CLICK,
  });
  written('written by a handler kept in an object', {
    setup: `${COUNT}\n${INC}\n  const handlers = { inc };\n  console.log(handlers);`,
    markup: CLICK,
  });
  written('written by a function a function the setup calls calls', {
    setup: `${COUNT}\n${INC}\n  const start = () => inc();\n  start();`,
    markup: CLICK,
  });
  written('written by a handler that is a let', {
    setup: `${COUNT}\n  let inc = () => count(count() + 1);`,
    markup: CLICK,
  });
  written('written by a function in an object', {
    setup: `${COUNT}\n  const actions = { inc: () => count(count() + 1) };`,
    markup: '<button @click=${actions.inc}>${count()}</button>',
  });
  written('the signal passed to a call', { setup: `${COUNT}\n  console.log(count);`, markup: TEXT });
  written('the signal kept under another name', { setup: `${COUNT}\n  const same = count;\n  same(1);`, markup: TEXT });
  written('the signal given a subscriber', {
    setup: `${COUNT}\n  count.subscribe(() => {});`,
    markup: TEXT,
  });
  written('the signal passed on in the returned object', {
    setup: COUNT,
    markup: TEXT,
    more: ' onMount: ((s: typeof count) => () => s(5))(count),',
  });
  written('written by a handler a template kept in a const names', {
    setup: `${COUNT}\n${INC}\n  const button = html\`<button @click=\${inc}>+</button>\`;`,
    markup: '${button}<p>${count()}</p>',
  });
  written("a module's signal", { module: 'const count = signal(0);', setup: '', markup: TEXT });
  written('a signal declared with let', { setup: '  let count = signal(0);', markup: TEXT });
  written('a name the setup declares twice', {
    setup: `${COUNT}\n  const later = () => {\n    const count = signal(5);\n    return count;\n  };`,
    markup: '<p @click=${later}>${count()}</p>',
  });
  written('a name a parameter of the setup also has', {
    setup: `${COUNT}\n  const show = (count: number) => String(count);`,
    markup: '<p @click=${show}>${count()}</p>',
  });
  written('a first value that is not a literal', { setup: '  const count = signal(Date.now());', markup: TEXT });
  written('an empty text, which the template holds as a space', { setup: "  const count = signal('');", markup: TEXT });
  written('a development build that keeps signals through a hot update', { setup: COUNT, markup: TEXT, hot: true });

  test('in a when() branch and in a repeat() row, which are made later', () => {
    const js = compile({
      setup: `${COUNT}\n  const open = signal(true);\n  const rows = signal([{ id: 1 }]);`,
      markup:
        '<div>${when(open(), html`<q>${count()}</q>`)}<ul>${repeat(rows(), (row) => html`<li>${row.id} ${count()}</li>`, { key: "id" })}</ul></div>',
    });
    expect(js).toMatch(/_b\d+\.data = count\(\) \?\? ''/);
    expect(js).toMatch(/_st\d+\.data = \(count\(\)\) \?\? ''/);
  });

  test('a class toggle, a property and a style, which the template does not hold', () => {
    const js = compile({
      setup: "  const on = signal(true);\n  const name = signal('a');\n  const look = signal('color: red');",
      markup:
        '<p class:on=${on()} style=${look()}><input value=${name()} disabled=${on()} /><b style="color: ${name()}">x</b></p>',
    });
    expect(js).toMatch(/classList\.toggle\('on', !!\(on\(\)\)\)/);
    expect(js).toMatch(/\.style\.cssText = look\(\)/);
    expect(js).toMatch(/\.value = \(name\(\)\) \?\? ''/);
    expect(js).toMatch(/\.disabled = on\(\)/);
    expect(js).toMatch(/\.style\.color = name\(\)/);
  });

  test('a template passed to a child as a slot', () => {
    const js = compile({
      module:
        "const Card = defineComponent<{ body: import('thane').Fragment }>(({ props }) => html`<div>${props.body}</div>`);",
      setup: COUNT,
      markup: '${Card({ body: html`<p>${count()}</p>` })}',
    });
    expect(writesFirst(js)).toBe(true);
  });
});
