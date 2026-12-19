/**
 * THANE414 (no-uncalled-signal) in a project with types: a signal a template is given without its call is
 * reported once, under the rule's code and with the call to write, whatever the signal comes from. The type
 * check reports it in the place of its own error (uncalled-signals.ts), and the lint rule reports the one
 * TypeScript accepts, a signal as an event's handler. Each case is a project of its own, checked as
 * `thane check` checks it. The rule on a file without types is in thane-linter/silent-failures.test.ts.
 */
import { describe, expect, test } from 'bun:test';
import { checkExample } from '../../testing/examples.js';

const DOCS = '  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane414';
const lines = (...source: string[]): string => source.join('\n') + '\n';

/** What a check prints for a value given without its call, at `where` */
const value = (where: string, name: string): string =>
  `src/main.ts:${where} - error THANE414: \`\${${name}}\` is the signal \`${name}\` itself, a function, and not its value.\n` +
  `  fix: Call it: \`\${${name}()}\`.\n${DOCS}`;

const STORE = lines(
  '// store.ts',
  "import { signal, computed } from 'thane';",
  '',
  'export const open = signal(false);',
  'export const names = signal<string[]>([]);',
  'export const cart = { count: signal(1), total: computed(() => 2) };',
  '',
  '// main.ts',
);

describe('a signal given without its call is reported once, as THANE414', () => {
  test('a signal the file declares, as content and as an attribute: no type error beside it', async () => {
    const printed = await checkExample(
      lines(
        "import { defineComponent, signal, html } from 'thane';",
        '',
        'export const Search = defineComponent(() => {',
        "  const query = signal('');",
        "  const theme = signal('light');",
        '  return html`<p class=${theme}>${query}</p>`;',
        '});',
      ),
    );
    expect(printed).toBe([value('6:26', 'theme'), value('6:35', 'query')].join('\n'));
  }, 60000);

  test("a store's signal, a member of an object and a signal prop are signals by their types", async () => {
    const printed = await checkExample(
      STORE +
        lines(
          "import { defineComponent, html, type ReadonlySignal } from 'thane';",
          "import { open, cart } from './store.js';",
          '',
          'export const Panel = defineComponent<{ label: ReadonlySignal<string> }>(({ props }) => {',
          '  return html`<p title=${props.label}>${open} ${cart.count} ${(cart.total)}</p>`;',
          '});',
        ),
    );
    expect(printed).toBe(
      [
        value('5:26', 'props.label'),
        value('5:41', 'open'),
        value('5:49', 'cart.count'),
        value('5:64', 'cart.total'),
      ].join('\n'),
    );
  }, 60000);

  test('a signal as the handler of an event, which TypeScript accepts, is the lint rule’s', async () => {
    const printed = await checkExample(
      STORE +
        lines(
          "import { defineComponent, html } from 'thane';",
          "import { open, cart } from './store.js';",
          '',
          'export const Panel = defineComponent(() => html`<button @click=${open} @focus=${cart.count}>Open</button>`);',
        ),
    );
    expect(printed).toBe(
      [
        'src/main.ts:4:66 - error THANE414: `@click=${open}` calls the signal `open` with the event, which sets it to the event.',
        '  fix: Write the call the event runs, with the value to set: `@click=${open(…)}`.',
        DOCS,
        'src/main.ts:4:81 - error THANE414: `@focus=${cart.count}` calls the signal `cart.count` with the event, which sets it to the event.',
        '  fix: Write the call the event runs, with the value to set: `@focus=${cart.count(…)}`.',
        DOCS,
      ].join('\n'),
    );
  }, 60000);

  test('the condition of a when() and the list of a repeat(), and no error for the row that follows from it', async () => {
    const printed = await checkExample(
      STORE +
        lines(
          "import { defineComponent, when, repeat, html } from 'thane';",
          "import { open, names } from './store.js';",
          '',
          'export const Panel = defineComponent(() => {',
          '  return html`',
          '    ${when(open, html`<p>Open</p>`)}',
          '    <ul>${repeat(names, (name) => html`<li>${name.toUpperCase()}</li>`)}</ul>',
          '  `;',
          '});',
        ),
    );
    expect(printed).toBe(
      [
        'src/main.ts:6:12 - error THANE414: `when(open, …)` is given the signal `open` itself, a function, which is always truthy.',
        '  fix: Call it: `when(open(), …)`.',
        DOCS,
        'src/main.ts:7:18 - error THANE414: `repeat(names, …)` is given the signal `names` itself, a function, which lists nothing.',
        '  fix: Call it: `repeat(names(), …)`.',
        DOCS,
      ].join('\n'),
    );
  }, 60000);
});

describe('what is not an uncalled signal stays as it was', () => {
  test('a signal where the template takes the signal: bind:, a child’s prop, a when() that asks whether it is there', async () => {
    const printed = await checkExample(
      lines(
        "import { defineComponent, signal, when, html, type ReadonlySignal } from 'thane';",
        '',
        'const Size = defineComponent<{ count: ReadonlySignal<number>; hint?: ReadonlySignal<string> }>(({ props }) => {',
        '  return html`<span>${props.count()}${when(props.hint, html`<b>!</b>`)}</span>`;',
        '});',
        '',
        'export const Counter = defineComponent(() => {',
        '  const count = signal(0);',
        "  const name = signal('');",
        '  return html`<input bind:value=${name} />${Size({ count })}`;',
        '});',
      ),
    );
    expect(printed).toBe('');
  }, 60000);

  test('a type error that is about something else keeps TypeScript’s words: in a bind:, and inside a when()', async () => {
    const printed = await checkExample(
      lines(
        "import { defineComponent, signal, when, html } from 'thane';",
        '',
        'export const Counter = defineComponent(() => {',
        '  const count = signal(0);',
        '  const user = signal({ name: "Ada" });',
        '  return html`<input bind:value=${count} />${when(count() > 0, html`<p>${user()}</p>`)}`;',
        '});',
      ),
    );
    expect(printed).not.toContain('THANE414');
    expect(printed).toContain("src/main.ts:6:35 - error TS1360: Type 'Signal<number>' does not satisfy");
    expect(printed).toContain(
      " - error TS1360: Type '{ name: string; }' does not satisfy the expected type 'ThaneContent'.",
    );
  }, 60000);

  test('a signal alone in a tag is not one to call: that is the place of an element ref, and the build says so', async () => {
    const printed = await checkExample(
      lines(
        "import { defineComponent, signal, html } from 'thane';",
        '',
        'export const Field = defineComponent(() => {',
        '  const disabled = signal(false);',
        '  return html`<input ${disabled} />`;',
        '});',
      ),
    );
    expect(printed).not.toContain('THANE414');
    expect(printed).toContain("a ${…} alone in an element's tag is an element ref");
  }, 60000);

  test('a bind: that there is not is THANE017 alone: the signal it is given is not one to call', async () => {
    const printed = await checkExample(
      lines(
        "import { defineComponent, signal, html } from 'thane';",
        '',
        'export const Field = defineComponent(() => {',
        "  const label = signal('');",
        '  return html`<p bind:text=${label}></p>`;',
        '});',
      ),
    );
    expect(printed).toBe(
      [
        'src/main.ts:5:18 - error THANE017: `bind:text` on `<p>` is not a two-way binding.',
        '  fix: Use `bind:value=${signal}` or `bind:checked=${signal}`, the two there are.',
        '  docs: https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane017',
      ].join('\n'),
    );
  }, 60000);

  test('a file whose type errors are turned off is reported by the lint rule', async () => {
    const printed = await checkExample(
      STORE +
        lines(
          '// @ts-nocheck',
          "import { defineComponent, signal, html } from 'thane';",
          "import { open } from './store.js';",
          '',
          'export const Search = defineComponent(() => {',
          "  const query = signal('');",
          '  return html`<p>${query} ${open}</p>`;',
          '});',
        ),
    );
    expect(printed).toBe([value('7:20', 'query'), value('7:29', 'open')].join('\n'));
  }, 60000);
});

describe('`lint` sets the severity of THANE414 where the type check reports it too', () => {
  const SOURCE = lines(
    "import { defineComponent, signal, html } from 'thane';",
    '',
    'export const Search = defineComponent(() => {',
    "  const query = signal('');",
    '  return html`<p>${query}</p>`;',
    '});',
  );

  test('"warning" reports it as a warning, and the type error stays out', async () => {
    const printed = await checkExample(SOURCE, { lint: { THANE414: 'warning' } });
    expect(printed).toBe(value('5:20', 'query').replace(' - error THANE414', ' - warning THANE414'));
  }, 60000);

  test('"off" leaves the type error as TypeScript words it', async () => {
    const printed = await checkExample(SOURCE, { lint: { THANE414: 'off' } });
    expect(printed).toBe(
      "src/main.ts:5:20 - error TS1360: Type 'Signal<string>' does not satisfy the expected type 'ThaneContent'.",
    );
  }, 60000);
});
