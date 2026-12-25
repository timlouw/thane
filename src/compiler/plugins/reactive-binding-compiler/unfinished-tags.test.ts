/**
 * Mistakes in the markup of a template. A template that ends inside a tag, a quoted value or a comment is the template's fault, reported as one
 * (THANE009) where it is written, with what to write. The parser read on to the end and found no element and no
 * binding in what was left: the component's template built with its `${…}` shown as written (in a browser the
 * unfinished tag is dropped, so the page showed nothing), a when() branch failed as a fault of the compiler
 * (THANE202), and a list's row as a row without an element (THANE007).
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';
import { ErrorCode, TemplateError } from '../../errors.js';

let fileId = 0;
const NAMES = { components: new Map(), fragments: new Map() };

const source = (template: string): string => `import { defineComponent, signal, html, when, repeat } from 'thane';
export const App = defineComponent(() => {
  const label = signal('a');
  const on = signal(true);
  const items = signal([{ id: 1, name: 'a' }]);
  const open = () => {};
  return { template: html\`${template}\` };
});
`;

const compile = (template: string): string => {
  const out = transformDefineComponentSource(source(template), `/virtual/unfinished-tags-${fileId++}.ts`, NAMES);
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

const VALUE = (name: string, tag: string, quote: string): [string, string] => [
  `The value of \`${name}\` on \`<${tag}>\` opens with a quote that is never closed, so the rest of the template is read as the value.`,
  `Close the value where it ends: \`${name}=${quote}…${quote}\`.`,
];
const TAG = (start: string): [string, string] => [
  `The tag \`${start}\` is never closed: the template ends inside it.`,
  'End the tag with `>`.',
];

describe('a template that ends inside a tag, a quoted value or a comment is a build error', () => {
  const rows: [name: string, template: string, message: [string, string], near: string][] = [
    [
      'a value without its closing quote',
      '<h1>Title</h1>\n<p class="note>${label()}</p>',
      VALUE('class', 'p', '"'),
      'class="note>${label()}</p>',
    ],
    [
      'in a when() branch',
      '<div>${when(on(), html`<p class="note>${label()}</p>`)}</div>',
      VALUE('class', 'p', '"'),
      'class="note>${label()}</p>',
    ],
    [
      'in a row of a list',
      '<ul>${repeat(items(), (item) => html`<li title=\'x>${item.name}</li>`, { key: "id" })}</ul>',
      VALUE('title', 'li', "'"),
      "title='x>${item.name}</li>",
    ],
    [
      'a tag without its >, with an event on it',
      '<p>${label()}</p><button @click=${open}',
      TAG('<button @click=${open}'),
      '<button @click=${open}',
    ],
    ['a closing tag without its >', '<div><p>${label()}</p></div', TAG('</div'), '</div'],
    [
      'a comment without its end',
      '<p>${label()}</p><!-- todo <b>${label()}</b>',
      [
        'The comment `<!-- todo <b>${label()}</b>` is never closed, so the rest of the template is inside it.',
        'End the comment with `-->`.',
      ],
      '<!-- todo <b>${label()}</b>',
    ],
  ];
  for (const [name, template, message, near] of rows) {
    test(name, () => {
      const error = failure(template);
      expect([error.code, error.problem, error.fix]).toEqual([ErrorCode.TEMPLATE_STRUCTURE, ...message]);
      expect(error.near).toBe(near);
      // Located where the unfinished part starts, in the file as written
      expect(error.position).toBe(source(template).indexOf(near));
    });
  }

  test('a template that is finished compiles: a > in a value, a quote in text, a < that starts no tag', () => {
    expect(() => compile('<p title="a > b" class=${label()}>it\'s ${label()} < 3</p>')).not.toThrow();
    expect(() => compile('<p>${label()}</p><!-- a note --><input value=${label()} />')).not.toThrow();
  });
});

describe("a mistake in a template is reported where it is written, in the source's own words", () => {
  const rows: [name: string, template: string, code: ErrorCode, message: [string, string], near: string][] = [
    [
      "no space after a tag's name",
      '<p>${label()}</p><button@click=${open}>x</button>',
      ErrorCode.TEMPLATE_STRUCTURE,
      ['`<button` has no space after it: `@` cannot be part of a tag name.', 'Write `<button @…`.'],
      '<button@click=${open}>x</button>',
    ],
    [
      'the same in a row of a list',
      '<ul>${repeat(items(), (item) => html`<li@click=${open}>${item.name}</li>`, { key: "id" })}</ul>',
      ErrorCode.TEMPLATE_STRUCTURE,
      ['`<li` has no space after it: `@` cannot be part of a tag name.', 'Write `<li @…`.'],
      '<li@click=${open}>${item.name}</li>',
    ],
    [
      'an event attribute without a name',
      '<p>${label()}</p><i @=${open}>x</i>',
      ErrorCode.EVENT_MODIFIER,
      ['`@` names no event, so its handler is never called.', 'Write the event after it: `@click=${handler}`.'],
      '@=${open}',
    ],
    [
      'an event attribute with a modifier and no name',
      '<p>${label()}</p><i @.prevent=${open}>x</i>',
      ErrorCode.EVENT_MODIFIER,
      [
        '`@.prevent` names no event, so its handler is never called.',
        'Write the event after it: `@click.prevent=${handler}`.',
      ],
      '@.prevent=${open}',
    ],
    [
      'a list with an empty row',
      '<ul>${repeat(items(), (item) => html``)}</ul>',
      ErrorCode.REPEAT_ROW_ROOT,
      [
        'A `repeat()` row has 0 root elements, and a row is one element, which the list clones and keeps track of.',
        "Wrap the row's content in one element.",
      ],
      '${repeat(items(), (item) => html``)}',
    ],
    [
      'the same in a row of another list',
      '<ul>${repeat(items(), (item) => html`<li>${repeat(items(), (other) => html``)}</li>`)}</ul>',
      ErrorCode.REPEAT_ROW_ROOT,
      [
        'A `repeat()` row has 0 root elements, and a row is one element, which the list clones and keeps track of.',
        "Wrap the row's content in one element.",
      ],
      '${repeat(items(), (other) => html``)}',
    ],
    [
      'a row of text that reads as a call',
      '<ul>${repeat(items(), (item) => html`name(${item.name})`)}</ul>',
      ErrorCode.REPEAT_ROW_ROOT,
      [
        'A `repeat()` row has 0 root elements, and a row is one element, which the list clones and keeps track of.',
        "Wrap the row's content in one element.",
      ],
      '${repeat(items(), (item) => html`name(${item.name})`)}',
    ],
    [
      'a directive in a branch of a row',
      '<ul>${repeat(items(), (item) => html`<li>${when(item.on, html`<b>${when(item.name)}</b>`)}</li>`)}</ul>',
      ErrorCode.WHEN_ARGUMENTS,
      [
        '`${when(item.name)}` has a condition and no template to show.',
        'Give it the template it shows: `${when(open(), html`<p>Open</p>`)}`.',
      ],
      '${when(item.name)}',
    ],
    [
      'a directive in a list of a row',
      '<ul>${repeat(items(), (item, i) => html`<li>${repeat(item.all, (one) => html`<b>${when(one.a && item.b && i > 1)}</b>`)}</li>`)}</ul>',
      ErrorCode.WHEN_ARGUMENTS,
      [
        '`${when(one.a && item.b && i > 1)}` has a condition and no template to show.',
        'Give it the template it shows: `${when(open(), html`<p>Open</p>`)}`.',
      ],
      '${when(one.a && item.b && i > 1)}',
    ],
  ];
  for (const [name, template, code, message, near] of rows) {
    test(name, () => {
      const error = failure(template);
      expect([error.code as string, error.problem, error.fix]).toEqual([code, ...message]);
      expect(error.position).toBe(source(template).indexOf(near));
    });
  }
});
