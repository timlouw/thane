/**
 * `when()` has one form: in content, `${when(condition, then, otherwise?)}`. Without an else-branch it is one
 * conditional over two anchors; with one it is a branch pair over three. A `when()` that is not a conditional is
 * THANE014, and one in an element's tag is THANE016, whose fix is the line to write for that element.
 */
import { describe, expect, test } from 'bun:test';
import { ErrorCode, TemplateError } from '../../errors.js';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;
const compile = (template: string, setup = ''): string => {
  const source = `import { defineComponent, html, signal, when, repeat } from 'thane';
export const App = defineComponent<{ label: string }>(({ props }) => {
  const open = signal(false);
  const n = signal(1);
  ${setup}
  return { template: html\`${template}\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/when-forms-${fileId++}.ts`);
  if (out === null) throw new Error('not compiled');
  return out;
};
const templateOf = (out: string): string => /const __tpl = __T\(`([^`]*)`\)/.exec(out)?.[1] ?? '';

/** The template error a template is refused with */
const refused = (template: string, setup = ''): TemplateError => {
  try {
    compile(template, setup);
  } catch (error) {
    if (error instanceof TemplateError) return error;
    throw error;
  }
  throw new Error(`compiled: ${template}`);
};

/** A compiled module without the name of its file, which numbers each compile */
const unnamed = (out: string): string => out.replace(/when-forms-\d+/g, '');

describe('when() in content', () => {
  test('without an else-branch: one conditional over two anchors, bound on the signal itself', () => {
    const out = compile('<div>${when(open(), html`<p>${n()}</p>`)}</div>');
    expect(templateOf(out)).toBe('<div><!----><!----></div>');
    expect(out).toMatch(/__bindIf\(_ws_b\d+, _we_b\d+, open, `<p><!---->1<!----><\/p>`, \(_c\) => \{/);
    expect(out).not.toContain('__bindIfExpr');
  });

  test('without an else-branch, over an expression: one __bindIfExpr', () => {
    const out = compile('<div>${when(n() > 1, html`<p>many</p>`)}</div>');
    expect(out.match(/__bindIfExpr\(/g)).toHaveLength(1);
    expect(out).toContain('() => n() > 1, `<p>many</p>`');
  });

  test('an empty else-branch is the same as none', () => {
    const withEmpty = compile('<div>${when(open(), html`<p>a</p>`, html``)}</div>');
    const without = compile('<div>${when(open(), html`<p>a</p>`)}</div>');
    expect(unnamed(withEmpty)).toBe(unnamed(without));
  });

  test('with an else-branch: two bindings over three anchors, the initial branch pre-rendered', () => {
    const out = compile('<div>${when(open(), html`<p>on</p>`, html`<p>off</p>`)}</div>');
    expect(templateOf(out)).toBe('<div><!----><!----><p>off</p><!----></div>');
    expect(out).toContain('() => open(), `<p>on</p>`');
    expect(out).toContain('() => !(open()), `<p>off</p>`');
  });

  test('one inside a row or a branch is the conditional of that row or branch', () => {
    const out = compile(
      '<ul>${repeat([1, 2], (i) => html`<li>${when(open(), html`<b>${i}</b>`)}</li>`)}</ul>${when(n(), html`${when(open(), html`<i>x</i>`)}`)}',
    );
    expect(out).toContain('__bindIf(');
  });
});

describe('THANE014: a when() that is not a conditional', () => {
  test('a condition alone', () =>
    expect(() => compile('<div>${when(open())}</div>')).toThrow(
      'THANE014: `${when(open())}` has a condition and no template to show. ' +
        'Give it the template it shows: `${when(open(), html`<p>Open</p>`)}`.',
    ));

  test('more than three arguments', () =>
    expect(() => compile('<div>${when(open(), html`a`, html`b`, html`c`)}</div>')).toThrow(
      'THANE014: `${when(open(), html`a`, html`b`, html`c`)}` gives `when()` 4 arguments, and it takes a condition and one or two templates. ' +
        'Write `when(condition, html`…`, html`…`)`: the second template shows while the condition is false.',
    ));

  const NOT_A_TEMPLATE =
    "Make it an `html` template, a fragment, a component call, or a function `(value) => html`…`` of the condition's value.";

  test('a branch that is not a template', () =>
    expect(() => compile('<div>${when(open(), props.label)}</div>')).toThrow(
      `THANE014: \`when()\`'s second argument, \`props.label\`, is not a template. ${NOT_A_TEMPLATE}`,
    ));

  test('an else-branch that is not a template', () =>
    expect(() => compile('<div>${when(open(), html`a`, "b")}</div>')).toThrow(
      `THANE014: \`when()\`'s third argument, \`"b"\`, is not a template. ${NOT_A_TEMPLATE}`,
    ));
});

describe("THANE016: a when() in an element's tag", () => {
  const IN_CONTENT = 'and a conditional goes in content, around the element it shows.';
  /** The line a fix says to write */
  const lineOf = (error: TemplateError): string => /^Write `(.*)`\.$/.exec(error.fix)?.[1] ?? '';

  test('is a build error whose fix is the line to write for that element', () => {
    const error = refused('<div><p class="a" ${when(open())}>Hello ${n()}</p></div>');
    expect(error.code).toBe(ErrorCode.TAG_VALUE);
    expect(error.problem).toBe(`\`\${when(open())}\` is in the tag of \`<p>\`, ${IN_CONTENT}`);
    expect(error.fix).toBe('Write `${when(open(), html`<p class="a">Hello ${n()}</p>`)}`.');
    expect(error.near).toBe('${when(open())}');
  });

  test('the line compiles, and to what the element in a conditional is', () => {
    const line = lineOf(refused('<div><p class="a" ${when(open())}>Hello ${n()}</p></div>'));
    const out = compile(`<div>${line}</div>`);
    expect(out).toMatch(/__bindIf\(_ws_b\d+, _we_b\d+, open, `<p class="a">Hello <!---->1<!----><\/p>`/);
  });

  test('wherever the directive is among the attributes, the element is written without it', () => {
    expect(lineOf(refused('<p ${when(n() > 1 && open())} class="a" title=${n()}>x</p>'))).toBe(
      '${when(n() > 1 && open(), html`<p class="a" title=${n()}>x</p>`)}',
    );
    expect(lineOf(refused('<p\n  class="a"\n  ${when(open())}\n>\n  x\n</p>'))).toBe(
      '${when(open(), html`<p class="a" > x </p>`)}',
    );
    expect(lineOf(refused("<p ${when(pick({ a: '}' }))}>x</p>", 'const pick = (o: object) => o;'))).toBe(
      "${when(pick({ a: '}' }), html`<p>x</p>`)}",
    );
  });

  test('a void element and a self-closed one are written as they are', () => {
    expect(lineOf(refused('<input ${when(open())} value="1">'))).toBe('${when(open(), html`<input value="1">`)}');
    expect(lineOf(refused('<my-el ${when(open())} />'))).toBe('${when(open(), html`<my-el />`)}');
  });

  test('an element too long for the line is written as its tags around an ellipsis', () => {
    const error = refused(`<section class="panel" \${when(open())}><p>${'a long text '.repeat(20)}</p></section>`);
    expect(error.fix).toBe('Write `${when(open(), html`<section class="panel">…</section>`)}`.');
    const long = refused(`<section class="${'panel '.repeat(40)}" \${when(open())}><p>x</p></section>`);
    expect(long.fix.length).toBeLessThanOrEqual(160);
    expect(long.fix).toMatch(/^Write `\$\{when\(open\(\), html`<section class="panel panel .*…<\/section>`\)\}`\.$/);
  });

  test('in a row and in a branch, it is the row or the branch that is refused', () => {
    expect(lineOf(refused('<ul>${repeat([1, 2], (i) => html`<li><b ${when(open())}>${i}</b></li>`)}</ul>'))).toBe(
      '${when(open(), html`<b>${i}</b>`)}',
    );
    expect(lineOf(refused('${when(n(), html`<i ${when(open())}>x</i>`)}'))).toBe('${when(open(), html`<i>x</i>`)}');
  });

  test('with more than a condition, or on an element that never ends, the fix is the form to write', () => {
    const FORM = 'Write it around the element: `${when(open(), html`<p>Open</p>`)}`.';
    expect(refused('<p ${when(open(), html`<b>x</b>`)}>y</p>').fix).toBe(FORM);
    expect(refused('<div><p ${when(open())}>y</div>').fix).toBe(FORM);
  });

  test('the first one of a template is the one reported', () => {
    const error = refused('<p ${when(open())}>a</p><b ${when(n())}>b</b>');
    expect(error.fix).toBe('Write `${when(open(), html`<p>a</p>`)}`.');
  });
});
