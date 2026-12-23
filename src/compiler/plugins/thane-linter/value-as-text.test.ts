/**
 * THANE433 (value-as-text): a value or a block written in another framework's form, and markup in a string, which
 * a page shows as text.
 */
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { ErrorCode } from '../../errors.js';
import { valueAsText } from './rules/index.js';

/** What the rule reports for a template of a component: each diagnostic as its column and its two sentences */
const lint = (template: string): string[] => {
  const source = [
    "import { computed, defineComponent, html, repeat, signal, when } from 'thane';",
    "import { user } from './user.js';",
    'export const App = defineComponent<{ title: string }>(({ props }) => {',
    "  const name = signal('a');",
    '  const total = computed(() => 1);',
    '  const label = () => name();',
    '  const save = () => {};',
    `  return html\`${template}\`;`,
    '});',
  ].join('\n');
  const sourceFile = ts.createSourceFile('test.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics = valueAsText.check(sourceFile, 'test.ts');
  const start = '  return html`'.length;
  for (const { code, severity, location } of diagnostics) {
    expect({ code, severity, line: location?.line }).toEqual({
      code: ErrorCode.VALUE_AS_TEXT,
      severity: 'error',
      line: 8,
    });
  }
  return diagnostics.map(({ message, fix, location }) => `${location!.column - start}: ${message} ${fix}`);
};

const braces = (written: string, value: string): string =>
  `\`${written}\` is text here, and the page shows it with its braces. Write \`\${${value}}\`.`;

describe('THANE433: what a page would show as text', () => {
  test('a name of the file in braces: in content and in an attribute, with one pair, two, or an escaped `$`', () => {
    expect(lint('<p>{label()}</p>')).toEqual([`4: ${braces('{label()}', 'label()')}`]);
    expect(lint('<p title="{props.title}">a</p>')).toEqual([`11: ${braces('{props.title}', 'props.title')}`]);
    expect(lint('<p title={user.name}>{{ user.name | uppercase }}</p>')).toEqual([
      `10: ${braces('{user.name}', 'user.name')}`,
      `22: ${braces('{{ user.name | uppercase }}', 'user.name')}`,
    ]);
    expect(lint('<p>\\${label()}</p>')).toEqual([`4: ${braces('\\${label()}', 'label()')}`]);
    expect(lint('<p>${name()} of {label() ?? 1}</p>')).toEqual([`17: ${braces('{label() ?? 1}', 'label() ?? 1')}`]);
  });

  test('a signal is written with its call', () => {
    expect(lint('<p>{{ name }}</p>')).toEqual([`4: ${braces('{{ name }}', 'name()')}`]);
    expect(lint('<p>{total.length}</p>')).toEqual([`4: ${braces('{total.length}', 'total().length')}`]);
    expect(lint('<p>{name()}</p>')).toEqual([`4: ${braces('{name()}', 'name()')}`]);
  });

  test('braces that hold no expression of the file are text', () => {
    expect(lint('<p>{ "a": 1 } {other} {name: 1} {name, total} {} { } {1}</p>')).toEqual([]);
    expect(lint('<p>name() (name) [name] $name</p>')).toEqual([]);
  });

  test('so are the ones an element shows as written, with bindings among them, and not the ones after it', () => {
    expect(
      lint('<pre>{name()} ${name()} {{ name }}</pre><code>{#if name}</code><textarea>{name()}</textarea>'),
    ).toEqual([]);
    expect(lint('<style>a{name:b}</style><script>if (a) {name()}</script>')).toEqual([]);
    expect(lint('<code>${name()}</code><p>{label()}</p>')).toEqual([`26: ${braces('{label()}', 'label()')}`]);
  });

  test("a block of Svelte's or Angular's, once for each", () => {
    expect(lint('{#each items as item}<li>a</li>{/each}')).toEqual([
      "1: `{#each items as item}` is a block of another framework, and text here. Write a list as `${repeat(items(), (item) => html`<li>…</li>`, { key: 'id' })}`.",
    ]);
    const when = 'Write a conditional as `${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}`.';
    expect(lint('{#if open}<p>a</p>{:else}<p>b</p>{/if}')).toEqual([
      `1: \`{#if open}\` is a block of another framework, and text here. ${when}`,
    ]);
    expect(lint('<p>@if (open()) { <b>a</b> }</p>')).toEqual([
      `4: \`@if (\` is a block of another framework, and text here. ${when}`,
    ]);
    expect(lint('<p>me@if.com, {#1}, @iffy (a)</p>')).toEqual([]);
  });

  test('markup in a string: joined rows, and a choice of two', () => {
    const [rows, ...none] = lint("<ul>${[1].map((n) => `<li>${n}</li>`).join('')}</ul>");
    expect(none).toEqual([]);
    expect(rows).toContain(
      'is markup in a string: the page shows it as text, with its tags. Make each row a template:',
    );
    expect(lint("<p>${name() ? '<b>yes</b>' : ''}</p>")).toEqual([
      "15: `'<b>yes</b>'` is markup in a string: the page shows it as text, with its tags. Make it a template: `${when(open(), html`<p>Open</p>`)}` for one that is there or not.",
    ]);
    // Text with a `<` in it, a string that a function is given, one in a tag, and one that is shown as code
    expect(
      lint("<p title=${'<b>a</b>'}>${'a < b'} ${label('<b>a</b>')} ${'<3'}</p><code>${'<b>a</b>'}</code>"),
    ).toEqual([]);
  });

  test('a script attribute that calls a function of the file, which the page does not have', () => {
    expect(lint('<button onclick="save()">a</button>')).toEqual([
      '9: `onclick="save(…)"` runs as a script of the page, which has no `save`. Write `@click=${save}`.',
    ]);
    expect(lint('<button onclick="history.back()">a</button>')).toEqual([]);
  });

  test('a template that is not thane’s html is not read', () => {
    const file = ts.createSourceFile(
      'a.ts',
      'const a = 1; const b = `{a}`; const c = css`p{a}`;',
      ts.ScriptTarget.Latest,
      true,
    );
    expect(valueAsText.check(file, 'a.ts')).toEqual([]);
  });
});
