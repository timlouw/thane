/**
 * JavaScript's control flow of templates is not a form a template takes: a ternary of templates, `cond &&
 * html\`…\`` and `items.map((item) => html\`…\`)` are build errors (THANE404) whose fix is the `when()` or the
 * `repeat()` to write, and that line compiles. A ternary, an `&&` and a `.map()` of text are values. And when()'s
 * narrowing form, `when(user(), (u) => html\`…\`)`, reads the value again wherever the branch reads its
 * parameter.
 */
import { describe, expect, test } from 'bun:test';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;
const NAMES = { components: new Map([['Card', { selector: 'x-card' }]]), fragments: new Map() };

const compile = (template: string, fragments: Record<string, string> = {}): string => {
  const declared = Object.entries(fragments)
    .map(([name, text]) => `\n  const ${name} = html\`${text}\`;`)
    .join('');
  const source = `import { defineComponent, html, signal, when, repeat } from 'thane';
type User = { id: number; name: string; tags: string[] };
const spinner = html\`<i class="spin"></i>\`;
export const App = defineComponent(() => {
  const open = signal(false);
  const ready = signal(true);
  const n = signal(1);
  const items = signal(['a', 'b']);
  const user = signal<User | null>(null);
  const users = signal<User[]>([]);
  const pick = (id: number) => id;${declared}
  return { template: html\`${template}\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/control-flow-${fileId++}.ts`, NAMES);
  if (out === null) throw new Error('not compiled');
  // The file name and ids differ between two compiles of the same code; an inlined fragment leaves its name
  return out.replace(/control-flow-\d+/g, '').replace(/\n  const \w+ = html``;/g, '');
};

/** The two templates compile to the same code; `fragments` are declared in the setup for the second */
const same = (written: string, means: string, fragments: Record<string, string> = {}) =>
  expect(compile(written)).toBe(compile(means, fragments));

/** The template error a template is refused with */
const refused = (template: string): TemplateError => {
  try {
    compile(template);
  } catch (error) {
    if (error instanceof TemplateError) return error;
    throw error;
  }
  throw new Error(`compiled: ${template}`);
};

describe('JavaScript control flow of templates is THANE404, with the directive to write', () => {
  const TERNARY = ' picks a template with a ternary, and in a template a conditional is `when()`.';
  const AND = ' shows a template with `&&`, and in a template a conditional is `when()`.';
  const MAP = ' makes rows with `.map()`, and in a template a list is `repeat()`.';

  /** `${written}` in content is refused for `why`; its fix is `line`, which compiles in its place */
  const writes = (written: string, why: string, line: string): void => {
    const error = refused(`<div>\${${written}}</div>`);
    expect(error.code).toBe(ErrorCode.NO_NESTED_HTML_TAGS);
    expect(error.problem).toBe(`\`${snippet(written)}\`${why}`);
    expect(error.fix).toBe(`Write \`\${${line}}\`.`);
    expect(error.near).toBe(written);
    expect(() => compile(`<div>\${${line}}</div>`)).not.toThrow();
  };

  test('a ternary of templates is a when() with two branches', () =>
    writes('open() ? html`<p>on</p>` : html`<p>off</p>`', TERNARY, 'when(open(), html`<p>on</p>`, html`<p>off</p>`)'));

  test('a ternary with nothing on one side is a when() with one branch, negated when the template is the else', () => {
    writes('open() ? html`<p>on</p>` : null', TERNARY, 'when(open(), html`<p>on</p>`)');
    writes("open() ? '' : html`<p>off</p>`", TERNARY, 'when(!open(), html`<p>off</p>`)');
    writes('n() > 1 ? undefined : html`<p>off</p>`', TERNARY, 'when(!(n() > 1), html`<p>off</p>`)');
  });

  test('cond && template is a when() with one branch', () =>
    writes('open() && html`<p>on</p>`', AND, 'when(open(), html`<p>on</p>`)'));

  test('a chain of ternaries is one when() in the else-branch of another', () =>
    writes(
      'n() > 2 ? html`<b>many</b>` : n() > 0 ? html`<i>some</i>` : html`<u>none</u>`',
      TERNARY,
      'when(n() > 2, html`<b>many</b>`, when(n() > 0, html`<i>some</i>`, html`<u>none</u>`))',
    ));

  test('fragments and child calls are branches, as they are written', () => {
    writes('ready() ? Card({ n: 1 }) : spinner', TERNARY, 'when(ready(), Card({ n: 1 }), spinner)');
    writes('open() && Card({ n: 1 })', AND, 'when(open(), Card({ n: 1 }))');
  });

  test('text beside a template is the template that shows it', () => {
    writes("open() ? html`<p>on</p>` : 'off'", TERNARY, 'when(open(), html`<p>on</p>`, html`off`)');
    writes('open() ? html`<p>on</p>` : n() + 1', TERNARY, 'when(open(), html`<p>on</p>`, html`${n() + 1}`)');
    writes("open() ? html`<p>on</p>` : 'a < b'", TERNARY, "when(open(), html`<p>on</p>`, html`${'a < b'}`)");
  });

  test('.map() of a template is a repeat(), with the row as it is written', () => {
    writes(
      'items().map((item, i) => html`<li>${i}: ${item}</li>`)',
      MAP,
      'repeat(items(), (item, i) => html`<li>${i}: ${item}</li>`)',
    );
    writes('items().map(() => html`<li>row</li>`)', MAP, 'repeat(items(), () => html`<li>row</li>`)');
  });

  test('.map() whose row is a child call is a repeat() of the component', () =>
    writes('users().map((u) => Card({ n: u.id }))', MAP, 'repeat(users(), (u) => Card({ n: u.id }))'));

  test('the control flow in a branch or a row is written out with it', () => {
    writes(
      'users().map((u) => html`<li>${u.tags.length ? html`<b>${u.name}</b>` : null}</li>`)',
      MAP,
      'repeat(users(), (u) => html`<li>${when(u.tags.length, html`<b>${u.name}</b>`)}</li>`)',
    );
    writes(
      'open() && html`<ul title=${open() ? "a" : "b"}>${items().map((item) => html`<li>${item}</li>`)}</ul>`',
      AND,
      'when(open(), html`<ul title=${open() ? "a" : "b"}>${repeat(items(), (item) => html`<li>${item}</li>`)}</ul>`)',
    );
  });

  test('a line longer than a sentence has its templates cut short', () => {
    const long = `<p class="${'note '.repeat(20)}">on</p>`;
    const error = refused(`<div>\${open() ? html\`${long}\` : html\`<p>off</p>\`}</div>`);
    expect(error.fix).toBe(
      'Write `${when(open(), html`<p class="note note note note note note note no…`, html`<p>off</p>`)}`.',
    );
    expect(error.fix.length).toBeLessThanOrEqual(160);
  });

  test('with a condition or a list too long for a line, the fix is the form to write', () => {
    const long = `pick(${'1, '.repeat(60)}1)`;
    expect(refused(`<div>\${${long} ? html\`<p>on</p>\` : null}</div>`).fix).toBe(
      'Write it with `when()`: `${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}`.',
    );
    expect(refused(`<div>\${${long} && html\`<p>on</p>\`}</div>`).fix).toBe(
      'Write it with `when()`: `${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}`.',
    );
    expect(refused(`<ul>\${items().filter(() => ${long}).map((item) => html\`<li>\${item}</li>\`)}</ul>`).fix).toBe(
      'Write it with `repeat()`: `${repeat(items(), (item) => html`<li>${item.name}</li>`)}`.',
    );
  });

  test('the error is located at the expression', () => {
    const error = refused('<div>\n  ${open() && html`<p>on</p>`}</div>');
    expect(error.position).toBeGreaterThan(0);
    expect(error.near).toBe('open() && html`<p>on</p>`');
  });

  test('a ternary of text is a value, and so is an && in an attribute: text bindings', () => {
    const out = compile(
      '<p class=${open() ? "on" : "off"} hidden=${open() && "until-found"}>${open() ? \'yes\' : \'no\'}</p>',
    );
    expect(out).not.toContain('__bindIf');
    expect(out).toContain('open() ? "on" : "off"');
    expect(out).toContain("open() ? 'yes' : 'no'");
    expect(out).toContain('open() && "until-found"');
  });

  test('text written after && in content is THANE404: it shows `false` while the condition is false', () => {
    const error = refused('<p>${open() && "shown"}</p>');
    expect(error.code).toBe(ErrorCode.NO_NESTED_HTML_TAGS);
    expect(error.problem).toBe(
      '`${open() && "shown"}` shows the left side of its `&&` while that is not truthy: the text `false`, or `0`.',
    );
    expect(error.fix).toBe('Write `${open() ? "shown" : \'\'}`.');
    expect(refused('<p>${count() > 0 && `${count()} left`}</p>').fix).toBe(
      "Write `${count() > 0 ? `${count()} left` : ''}`.",
    );
    // What && gives is not text written in the call: a value, as before
    expect(compile('<p>${open() && label()}</p>')).toContain('open() && label()');
  });

  test('a template, a fragment or a component as the value of an attribute stays a value: no markup is written into the tag', () => {
    // The type check refuses each (TS1360), and THANE404 the template. Their markup written into the tag gave
    // `<p title=<b>new</b>>`, and the parser's error about that
    const out = compile('<p title=${html`<b>new</b>`} lang=${spinner} dir=${Card()}>x</p>');
    expect(out).toContain('html`<b>new</b>`');
    expect(out).not.toContain('title=<b>');
    expect(out).not.toContain('lang=<i');
    expect(out).not.toContain('<x-card');
    // In content each is what it was
    const content = compile('<p>${html`<b>new</b>`}${spinner}${Card()}</p>');
    expect(content).toContain('<b>new</b><i class="spin"></i>');
    expect(content).toContain('x-card');
  });

  test('.map() of text, and of a call that is no component, is a text binding', () => {
    expect(compile("<p>${items().map((item) => item.toUpperCase()).join(', ')}</p>")).not.toContain(
      'createKeyedReconciler',
    );
    expect(compile('<p>${items().map((item) => pick(item.length))}</p>')).not.toContain('createKeyedReconciler');
  });
});

describe('a repeat() without a key, and a row function without a parameter', () => {
  test('rows without a key are keyed by their index', () =>
    expect(compile('<ul>${repeat(items(), (item) => html`<li>${item}</li>`)}</ul>')).toContain('(_, i) => i'));

  test('a row function without a parameter is compiled like a row that does not read its item', () => {
    const none = compile('<ul>${repeat(items(), () => html`<li>row ${n()}</li>`)}</ul>');
    expect(none).toContain('createKeyedReconciler');
    expect(none).toContain('__T(`<li>row <!----> <!----></li>`)');
    same(
      '<ul>${repeat(items(), () => html`<li>row ${n()}</li>`)}</ul>',
      '<ul>${repeat(items(), (_item) => html`<li>row ${n()}</li>`)}</ul>',
    );
  });
});
describe("when()'s narrowing form", () => {
  test('the branch reads the value again where it reads the parameter', () =>
    same(
      '<div>${when(user(), (u) => html`<p title=${u.name}>${u.name} #${u.id}</p>`, html`<p>none</p>`)}</div>',
      '<div>${when(user(), html`<p title=${user().name}>${user().name} #${user().id}</p>`, html`<p>none</p>`)}</div>',
    ));

  test('a call is read as written; an expression that is not a name, call, member or element, in parentheses', () => {
    same(
      '<div>${when(users().find((x) => x.id === n()), (u) => html`<p>${u.name}</p>`)}</div>',
      '<div>${when(users().find((x) => x.id === n()), html`<p>${users().find((x) => x.id === n()).name}</p>`)}</div>',
    );
    same(
      '<div>${when(open() && user(), (u) => html`<p>${u.name}</p>`)}</div>',
      '<div>${when(open() && user(), html`<p>${(open() && user()).name}</p>`)}</div>',
    );
  });

  test("handlers, a child's props, nested templates and shorthand properties read it too", () =>
    same(
      '<div>${when(user(), (u) => html`<button @click=${() => pick(u.id)}>${Card({ n: u.id })}</button>${repeat(u.tags, (t) => html`<i>${u.name}:${t}</i>`)}`)}</div>',
      '<div>${when(user(), html`<button @click=${() => pick(user().id)}>${Card({ n: user().id })}</button>${repeat(user().tags, (t) => html`<i>${user().name}:${t}</i>`)}`)}</div>',
    ));

  test('a function inside the branch that declares the same name keeps its own', () =>
    same(
      '<div>${when(user(), (u) => html`<i>${u.tags.map((u) => u.toUpperCase()).join()}</i>`)}</div>',
      '<div>${when(user(), html`<i>${user().tags.map((u) => u.toUpperCase()).join()}</i>`)}</div>',
    ));

  test('in a row, the condition may read the row item', () =>
    same(
      '<ul>${repeat(users(), (row) => html`<li>${when(row.tags[0], (tag) => html`<b>${tag}</b>`)}</li>`)}</ul>',
      '<ul>${repeat(users(), (row) => html`<li>${when(row.tags[0], html`<b>${row.tags[0]}</b>`)}</li>`)}</ul>',
    ));

  test('a function that does not take one named parameter, or whose body is not a template, is THANE014', () => {
    const fix = "Write it `(value) => html`…``: it receives the condition's value while it is truthy.";
    expect(() => compile('<div>${when(user(), (u, v) => html`<p>${u.name}</p>`)}</div>')).toThrow(
      'THANE014: The then-branch of `when(user(), (u, v) => html`<p>${u.name}</p>`)` is a function that does not take one named parameter. ' +
        fix,
    );
    expect(() => compile('<div>${when(user(), ({ name }) => html`<p>${name}</p>`)}</div>')).toThrow(
      'is a function that does not take one named parameter.',
    );
    expect(() => compile('<div>${when(user(), (u) => { return html`<p>${u.name}</p>`; })}</div>')).toThrow(
      'is a function whose body is not an `html` template. ' + fix,
    );
  });
});

describe('a when() written as a branch of a when()', () => {
  // What a when() as a branch means is the fragment that holds it, given by its name
  test('is the template that holds it: `when(a, A, when(b, B, C))` shows A, or else B, or else C', () =>
    same(
      '<div>${when(open(), html`<b>A</b>`, when(ready(), html`<i>B</i>`, html`<u>C</u>`))}</div>',
      '<div>${when(open(), html`<b>A</b>`, inner)}</div>',
      { inner: '${when(ready(), html`<i>B</i>`, html`<u>C</u>`)}' },
    ));

  test('as the then-branch too, and one that reads its value', () =>
    same(
      '<div>${when(open(), when(user(), (u) => html`<i>${u.name}</i>`), html`<u>C</u>`)}</div>',
      '<div>${when(open(), inner, html`<u>C</u>`)}</div>',
      { inner: '${when(user(), html`<i>${user().name}</i>`)}' },
    ));

  test('after a branch that reads its value', () =>
    same(
      '<div>${when(user(), (u) => html`<i>${u.name}</i>`, when(open(), html`<b>A</b>`))}</div>',
      '<div>${when(user(), html`<i>${user().name}</i>`, inner)}</div>',
      { inner: '${when(open(), html`<b>A</b>`)}' },
    ));

  test('three deep, with a fragment and a component call as the last branches', () =>
    same(
      '<div>${when(open(), html`<b>A</b>`, when(ready(), spinner, when(n() > 1, Card({}), html`<u>D</u>`)))}</div>',
      '<div>${when(open(), html`<b>A</b>`, outer)}</div>',
      { inner: '${when(n() > 1, Card({}), html`<u>D</u>`)}', outer: '${when(ready(), spinner, inner)}' },
    ));

  test('as the body of a branch function, where it reads the value the function is given', () =>
    same(
      '<div>${when(user(), (u) => when(u.tags.length, html`<b>${u.name}</b>`, html`<i>no tags</i>`))}</div>',
      '<div>${when(user(), inner)}</div>',
      { inner: '${when(user().tags.length, html`<b>${user().name}</b>`, html`<i>no tags</i>`)}' },
    ));

  test('and a branch function in that body reads its own value', () =>
    same(
      '<div>${when(open(), html`<b>A</b>`, when(user(), (u) => when(u.tags[0], (tag) => html`<i>${u.name}: ${tag}</i>`)))}</div>',
      '<div>${when(open(), html`<b>A</b>`, outer)}</div>',
      {
        inner: '${when(user().tags[0], html`<i>${user().name}: ${user().tags[0]}</i>`)}',
        outer: '${when(user(), inner)}',
      },
    ));

  describe('a template that holds one when() and nothing else, where a when() takes a template, is THANE014', () => {
    const FIX = 'Write the `when()` itself there, without the template around it: `when(a(), A, when(b(), B, C))`.';
    const problem = (written: string): string =>
      `\`${snippet(written)}\` is a template that holds one \`when()\` and nothing else, where a \`when()\` takes a template.`;

    test('as a branch', () => {
      const inner = 'html`${when(ready(), html`<i>B</i>`, html`<u>C</u>`)}`';
      for (const template of [
        `<div>\${when(open(), html\`<b>A</b>\`, ${inner})}</div>`,
        `<div>\${when(open(), ${inner}, html\`<b>A</b>\`)}</div>`,
        `<div>\${when(open(), ${inner})}</div>`,
      ]) {
        const error = refused(template);
        expect(error.code).toBe(ErrorCode.WHEN_ARGUMENTS);
        expect(error.problem).toBe(problem(inner));
        expect(error.fix).toBe(FIX);
      }
    });

    test('as the body of a branch function, and with space around the when()', () => {
      const body = 'html` ${when(u.tags.length, html`<b>${u.name}</b>`)} `';
      const error = refused(`<div>\${when(user(), (u) => ${body})}</div>`);
      expect(error.code).toBe(ErrorCode.WHEN_ARGUMENTS);
      expect(error.problem).toBe(problem(body));
    });

    test('a template with anything beside the when() is a template, and so is a row and a fragment by name', () => {
      for (const template of [
        '<div>${when(open(), html`<b>A</b>`, html`<p>${when(ready(), html`<i>B</i>`)}</p>`)}</div>',
        '<div>${when(open(), html`<b>A</b>`, html`or ${when(ready(), html`<i>B</i>`)}`)}</div>',
        '<div>${when(open(), html`${when(ready(), html`<i>B</i>`)}${when(n(), html`<u>C</u>`)}`)}</div>',
        '<ul>${repeat(users(), (u) => html`<li>${when(u.id > 1, html`<b>${u.name}</b>`)}</li>`)}</ul>',
      ]) {
        expect(() => compile(template)).not.toThrow();
      }
      expect(() =>
        compile('<div>${when(open(), inner)}</div>', { inner: '${when(ready(), html`<i>B</i>`)}' }),
      ).not.toThrow();
    });
  });

  test('a function that takes nothing is THANE014, and its fix is the template itself', () => {
    const error = refused('<div>${when(open(), () => html`<b>A</b>`)}</div>');
    expect(error.code).toBe(ErrorCode.WHEN_ARGUMENTS);
    expect(error.problem).toBe(
      'The then-branch of `when(open(), () => html`<b>A</b>`)` is a function that takes no parameter.',
    );
    expect(error.fix).toBe(
      'Write the template itself, `html`…``: a function is for a branch that reads the value, `(value) => html`…``.',
    );
  });

  test('and when all it gives is a `when()`, its fix is that `when()` as the branch', () => {
    // The template itself would be the next error: a template that holds one when() and nothing else
    const fix =
      'Write the `when()` itself as the branch, with no function and no template around it: `when(a(), when(b(), B, C))`.';
    expect(refused('<div>${when(open(), () => html`${when(ready(), html`<b>A</b>`)}`)}</div>').fix).toBe(fix);
    expect(refused('<div>${when(open(), () => html`\n  ${when(ready(), html`<b>A</b>`)}\n`)}</div>').fix).toBe(fix);
    expect(refused('<div>${when(open(), () => when(ready(), html`<b>A</b>`))}</div>').fix).toBe(fix);
    expect(refused('<div>${when(open(), () => html`<i>${when(ready(), html`<b>A</b>`)}</i>`)}</div>').fix).toBe(
      'Write the template itself, `html`…``: a function is for a branch that reads the value, `(value) => html`…``.',
    );
  });
});
