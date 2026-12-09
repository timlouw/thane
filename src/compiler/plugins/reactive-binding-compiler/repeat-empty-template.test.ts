/**
 * repeat()'s third argument is its options, `{ key, empty }`, written in the call. Every form the compiler
 * takes builds, pinned by what it emits: no options, a key as a property name or a function, an empty template
 * as an html template or a plain template literal. Anything else in the third argument, an option repeat() does
 * not have, and a fourth argument are build errors (THANE010).
 *
 * Its second argument is the row: an arrow function of the item and its index, written in the call, that
 * returns the row's template. A row written any other way is THANE010 too.
 */
import { describe, expect, test } from 'bun:test';
import { ErrorCode, TemplateError } from '../../errors.js';
import { buildAndReadJs } from '../../testing/build-project.js';
import { transformDefineComponentSource } from './index.js';

const DEV = { config: { strictTypeCheck: false } };
const ROW = '(it) => html`<li>${it.label}</li>`';

/** A component whose template is `<ul>${list}</ul>`, over items `{ id, label, kids }`. */
const app = (list: string): string => `
import { defineComponent, signal, mount } from 'thane';
export const H54App = defineComponent('h54-empty-template-app', () => {
  const items = signal([{ id: 1, label: 'A', kids: [{ id: 2, n: 'k' }] }]);
  return { template: html\`<ul>\${${list}}</ul>\` };
});
mount(H54App, { target: document.getElementById('app')! });
`;

const build = (list: string): Promise<string> => buildAndReadJs(app(list), DEV);

/** The markup of the list's empty template, or undefined when it has none. */
const emptyTemplateOf = (js: string): string | undefined => /_empty_b\d+ \?\?= __T\(`([^`]*)`\)/.exec(js)?.[1];

/** How the list keys its rows: by index, or by the property a key function reads. */
const keyOf = (js: string): string | undefined =>
  /\n\s*\(_, i\) => i,?\n/.test(js) ? 'index' : /\n\s*"(\w+)",?\n/.exec(js.slice(js.indexOf('_ct_b0,')))?.[1];

const TIMEOUT = 60_000;

describe("repeat()'s options", () => {
  for (const [what, list, empty, key] of [
    ['no options', `repeat(items(), ${ROW})`, undefined, 'index'],
    ['empty options', `repeat(items(), ${ROW}, {})`, undefined, 'index'],
    ['a key property', `repeat(items(), ${ROW}, { key: "id" })`, undefined, 'id'],
    ['a key function', `repeat(items(), ${ROW}, { key: (it) => it.id })`, undefined, 'id'],
    ['an html template', `repeat(items(), ${ROW}, { empty: html\`<li>none</li>\` })`, '<li>none</li>', 'index'],
    [
      'an html template and a key function',
      `repeat(items(), ${ROW}, { key: "id", empty: html\`<li>none</li>\` })`,
      '<li>none</li>',
      'id',
    ],
    ['a plain template literal', `repeat(items(), ${ROW}, { empty: \`<li>none</li>\` })`, '<li>none</li>', 'index'],
  ] as const) {
    test(
      `${what} builds`,
      async () => {
        const js = await build(list);
        expect(emptyTemplateOf(js)).toBe(empty);
        expect(keyOf(js)).toBe(key);
      },
      TIMEOUT,
    );
  }

  for (const [what, list, message] of [
    [
      'a key function as the third argument',
      `repeat(items(), ${ROW}, (it) => it.id)`,
      "THANE010: `repeat()`'s third argument, `(it) => it.id`, is not an object of options.",
    ],
    [
      'null as the third argument',
      `repeat(items(), ${ROW}, null)`,
      "THANE010: `repeat()`'s third argument, `null`, is not an object of options.",
    ],
    [
      'an empty template as the third argument',
      `repeat(items(), ${ROW}, html\`<li>none</li>\`)`,
      "THANE010: `repeat()`'s third argument, `html`<li>none</li>``, is not an object of options.",
    ],
    [
      'options in a variable',
      `repeat(items(), ${ROW}, opts)`,
      "THANE010: `repeat()`'s third argument, `opts`, is not an object of options.",
    ],
    [
      'an option repeat() does not have',
      `repeat(items(), ${ROW}, { trackBy: (it) => it.id })`,
      'THANE010: `trackBy` is not an option of `repeat()`.',
    ],
    [
      'a spread of options',
      `repeat(items(), ${ROW}, { ...opts })`,
      'THANE010: `...opts` is not written as an option of `repeat()`.',
    ],
    [
      'a function as the empty template',
      `repeat(items(), ${ROW}, { empty: (it) => it.id })`,
      "THANE010: `repeat()`'s `empty`, `(it) => it.id`, is not a template.",
    ],
    [
      'a key that is neither a name nor a function',
      `repeat(items(), ${ROW}, { key: 1 })`,
      "THANE010: `repeat()`'s key, `1`, is neither a property name nor a function of the item.",
    ],
    [
      'a fourth argument',
      `repeat(items(), ${ROW}, null, (it) => it.id)`,
      'THANE010: `repeat()` is given 4 arguments, and it takes three: the items, the row and its options.',
    ],
    [
      "the old form in a row's nested repeat()",
      'repeat(items(), (it) => html`<li><ol>${repeat(it.kids, (k) => html`<li>${k.n}</li>`, (k) => k.id)}</ol></li>`)',
      "THANE010: `repeat()`'s third argument, `(k) => k.id`, is not an object of options.",
    ],
  ] as const) {
    test(`${what} is a build error`, () => expect(build(list)).rejects.toThrow(message), TIMEOUT);
  }

  test(
    'a key that is not an identifier is read as a property',
    async () => expect(await build(`repeat(items(), ${ROW}, { key: 'data-id' })`)).toContain('(_k) => _k["data-id"]'),
    TIMEOUT,
  );
});

describe("repeat()'s row", () => {
  // The compiler reads the row's template in the call, and names the row's code by the two parameters. A row
  // it could not read was compiled as a value, and the component threw as it mounted; a parameter that was not
  // a name was copied into the row's code as written, which then did not parse
  const NAMES = " and a row's parameters are plain names: the item, then its index.";
  const APART = ' takes the item of a `repeat()` row apart,' + NAMES;
  const PARAMETER = ' is a parameter of a `repeat()` row,' + NAMES;
  const PARAMETER_FIX = "Write `(item) => …` or `(item, index) => …`: the item has the type of the list's items.";
  const NOT_ARROW = "is not an arrow function, and the compiler reads a row's template in the call.";
  const IN_THE_CALL = 'Write the row in the call: `repeat(items(), (item) => html`<li>${item.name}</li>`)`.';
  const NO_ROW_FIX = 'Give it the list and the row: `${repeat(items(), (item) => html`<li>${item.name}</li>`)}`.';

  /** The template error the list is refused with */
  const refused = (list: string): TemplateError => {
    try {
      transformDefineComponentSource(app(list), '/virtual/repeat-row.ts');
    } catch (error) {
      if (error instanceof TemplateError) return error;
      throw error;
    }
    throw new Error(`compiled: ${list}`);
  };

  for (const [what, list, problem, fix] of [
    ['a list without a row', 'repeat(items())', '`${repeat(items())}` has no row to show for each item.', NO_ROW_FIX],
    ['no argument', 'repeat()', '`${repeat()}` has no row to show for each item.', NO_ROW_FIX],
    ['a function by its name', 'repeat(items(), row)', `\`repeat()\`'s row, \`row\`, ${NOT_ARROW}`, IN_THE_CALL],
    [
      'a function expression',
      'repeat(items(), function (it) { return html`<li>${it.label}</li>`; })',
      `\`repeat()\`'s row, \`function (it) { return html\`<li>\${it.label}</li…\`, ${NOT_ARROW}`,
      IN_THE_CALL,
    ],
    [
      'a call that makes the row',
      'repeat(items(), rowOf(1))',
      `\`repeat()\`'s row, \`rowOf(1)\`, ${NOT_ARROW}`,
      IN_THE_CALL,
    ],
    [
      'a body in braces',
      'repeat(items(), (it) => { return html`<li>${it.label}</li>`; })',
      "`repeat()`'s row has a body in braces, `{ return html`<li>${it.label}</li>`; }`, and a row returns its template directly.",
      'Write the template after the arrow, `(item) => html`…``, and work a value out in a function the template calls.',
    ],
    [
      'a third parameter',
      'repeat(items(), (it, i, all) => html`<li>${it.label}</li>`)',
      "`repeat()`'s row has 3 parameters, `(it, i, all)`, and a row is given two: the item and its index.",
      'Write `(item, index) => …`.',
    ],
    [
      'an item taken apart',
      'repeat(items(), ({ id, label }) => html`<li data-id=${id}>${label}</li>`)',
      '`{ id, label }`' + APART,
      'Write `(item) => …` and read `item.id` in the row.',
    ],
    [
      'one property taken out under another name',
      'repeat(items(), ({ label: text }, i) => html`<li>${i} ${text}</li>`)',
      '`{ label: text }`' + APART,
      'Write `(item) => …` and read `item.label` in the row.',
    ],
    [
      'an array taken apart',
      'repeat(pairs, ([a, b]) => html`<li>${a} ${b}</li>`)',
      '`[a, b]`' + PARAMETER,
      PARAMETER_FIX,
    ],
    [
      'an item with a type',
      'repeat(items(), (it: { label: string }) => html`<li>${it.label}</li>`)',
      '`it: { label: string }`' + PARAMETER,
      PARAMETER_FIX,
    ],
    [
      'an index with a type',
      'repeat(items(), (it, i: number) => html`<li>${i} ${it.label}</li>`)',
      '`i: number`' + PARAMETER,
      PARAMETER_FIX,
    ],
    [
      'a default value',
      'repeat(items(), (it = none) => html`<li>${it.label}</li>`)',
      '`it = none`' + PARAMETER,
      PARAMETER_FIX,
    ],
    [
      'a rest parameter',
      'repeat(items(), (...all) => html`<li>${all.length}</li>`)',
      '`...all`' + PARAMETER,
      PARAMETER_FIX,
    ],
    [
      "the row of a row's nested repeat()",
      'repeat(items(), (it) => html`<li><ol>${repeat(it.kids, ({ n }) => html`<li>${n}</li>`)}</ol></li>`)',
      '`{ n }`' + APART,
      'Write `(item) => …` and read `item.n` in the row.',
    ],
  ] as const) {
    test(`${what} is THANE010, with what to write`, () => {
      const error = refused(list);
      expect({ code: error.code, problem: error.problem, fix: error.fix }).toEqual({
        code: ErrorCode.REPEAT_ARGUMENTS,
        problem,
        fix,
      });
    });
  }

  test(
    'a row the compiler cannot read fails the build',
    async () => {
      await expect(build('repeat(items(), row)')).rejects.toThrow(
        `THANE010: \`repeat()\`'s row, \`row\`, ${NOT_ARROW}`,
      );
      await expect(build('repeat(items(), ({ id, label }) => html`<li data-id=${id}>${label}</li>`)')).rejects.toThrow(
        'THANE010: `{ id, label }`' + APART,
      );
    },
    TIMEOUT,
  );

  for (const [what, row, rowCode] of [
    ['the item', '(it) => html`<li>${it.label}</li>`', '(it, _idx, _ref) =>'],
    ['the item without parentheses', 'it => html`<li>${it.label}</li>`', '(it, _idx, _ref) =>'],
    ['the item and its index', '(it, i) => html`<li>${i} ${it.label}</li>`', '(it, i, _ref) =>'],
    ['no parameter', '() => html`<li>row</li>`', '(_item, _idx, _ref) =>'],
  ] as const) {
    test(
      `a row of ${what} builds`,
      async () => expect(await build(`repeat(items(), ${row})`)).toContain(rowCode),
      TIMEOUT,
    );
  }
});

describe('THANE011 the empty template is one static element', () => {
  // It is inserted as one element while the list is empty: only a first element ever showed, text
  // alone threw when the list emptied, and a ${…} showed as written
  for (const [what, empty, markup] of [
    ['a void element', 'html`<hr>`', '<hr>'],
    ['one element with whitespace around it', 'html`  <li class="none">none</li>  `', '<li class="none">none</li>'],
  ] as const) {
    test(
      `${what} builds`,
      async () => expect(emptyTemplateOf(await build(`repeat(items(), ${ROW}, { empty: ${empty} })`))).toBe(markup),
      TIMEOUT,
    );
  }

  for (const [what, empty, message] of [
    [
      'two elements',
      'html`<li>no</li><li>items</li>`',
      "THANE011: `repeat()`'s `empty` template, `<li>no</li><li>items</li>`, is not one element.",
    ],
    ['text alone', 'html`No items`', "THANE011: `repeat()`'s `empty` template, `No items`, is not one element."],
    [
      'text next to an element',
      'html`No <b>items</b>`',
      "THANE011: `repeat()`'s `empty` template, `No <b>items</b>`, is not one element.",
    ],
    [
      'a binding',
      'html`<li>${items().length} items</li>`',
      "THANE011: `repeat()`'s `empty` template, `<li>${items().length} items</li>`, has a `${…}`, and it is static: the expression would be shown as written.",
    ],
  ] as const) {
    test(
      `${what} is a build error`,
      () => expect(build(`repeat(items(), ${ROW}, { empty: ${empty} })`)).rejects.toThrow(message),
      TIMEOUT,
    );
  }
});
