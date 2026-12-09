/**
 * An element whose start tag the browser drops (a table part outside a table, `<body>` in a template, a form
 * inside another) is not in the tree, so what is bound to the element has nowhere to go. That is the
 * template's fault, and is reported as one (THANE009) with the element's name. It was reported as a fault of
 * the compiler (THANE202): the code generator did not find the bound node. An element that is dropped and has
 * nothing bound to it compiles, as it did: its content stays where it is.
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';
import { ErrorCode, TemplateError } from '../../errors.js';

let fileId = 0;
const NAMES = { components: new Map(), fragments: new Map() };

const compile = (template: string): string => {
  const source = `import { defineComponent, signal, html, when, repeat, ref } from 'thane';
export const App = defineComponent(() => {
  const label = signal('a');
  const on = signal(true);
  const items = signal([{ id: 1, name: 'a' }]);
  const cell = ref<HTMLTableCellElement>();
  const open = () => {};
  return { template: html\`${template}\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/dropped-elements-${fileId++}.ts`, NAMES);
  if (out === null) throw new Error('not compiled');
  return out;
};

const failure = (template: string): TemplateError => {
  try {
    compile(template);
  } catch (error) {
    if (error instanceof TemplateError) return error;
    throw error;
  }
  throw new Error(`compiled: ${template}`);
};

const NOT_IN_A_TABLE = (tag: string): [string, string] => [
  `The browser drops \`<${tag}>\` because it is not inside a table, so what is bound to it has no element.`,
  `Put \`<${tag}>\` inside a \`<table>\`, or write an element that can stand here.`,
];

describe('a bound element whose start tag the browser drops is a build error that names it', () => {
  const rows: [name: string, template: string, tag: string][] = [
    ['an event on a row beside other elements', '<button>Home</button><tr @click=${open}><td>x</td></tr>', 'tr'],
    ['an attribute of a row in a <div>', '<div><tr class=${label()}><td>x</td></tr></div>', 'tr'],
    ['a class: condition on a cell in a <div>', '<div><td class:on=${on()}>x</td></div>', 'td'],
    ['a ref on a cell in a <p>', '<p><td ${cell}>x</td></p>', 'td'],
    ['in a when() branch', '<div>${when(on(), html`<p><tr title=${label()}><td>x</td></tr></p>`)}</div>', 'tr'],
    [
      'in a row of a list',
      '<ul>${repeat(items(), (item) => html`<li><td title=${item.name}>x</td></li>`, { key: "id" })}</ul>',
      'td',
    ],
  ];
  for (const [name, template, tag] of rows) {
    test(name, () => {
      const error = failure(template);
      expect([error.code, error.problem, error.fix]).toEqual([ErrorCode.TEMPLATE_STRUCTURE, ...NOT_IN_A_TABLE(tag)]);
      expect(error.near).toBe(`<${tag}`);
    });
  }

  test('<body> in a template', () => {
    const error = failure('<body class=${label()}><p>x</p></body>');
    expect([error.code, error.problem, error.fix]).toEqual([
      ErrorCode.TEMPLATE_STRUCTURE,
      'The browser drops `<body>` inside a template, so what is bound to it has no element.',
      "Bind an element of the template: `<body>` is the page's own.",
    ]);
  });

  test('a form inside another', () => {
    const error = failure('<form><form @submit=${open}><input></form></form>');
    expect([error.code, error.problem, error.fix]).toEqual([
      ErrorCode.TEMPLATE_STRUCTURE,
      'The browser drops a `<form>` inside another `<form>`, so what is bound to it has no element.',
      'Close the first `<form>` before the second, or keep one form.',
    ]);
  });
});

describe('a dropped element with nothing bound to it compiles as before', () => {
  test('a binding in its content is bound where the content stays', () => {
    const out = compile('<div><tr><td>${label()}</td></tr></div>');
    expect(out).toContain('__T(`<div><tr><td><!---->a<!----></td></tr></div>`)');
  });

  test('a row template is a table part at the top of its own template, where it is kept', () => {
    const out = compile(
      '<table><tbody>${repeat(items(), (item) => html`<tr title=${item.name}><td>${item.name}</td></tr>`, { key: "id" })}</tbody></table>',
    );
    expect(out).toContain('__T(`<tr title=""><td></td></tr>`)');
  });
});
