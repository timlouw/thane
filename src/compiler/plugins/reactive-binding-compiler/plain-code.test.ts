import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { asWritten, plainTemplates } from './plain-code.js';

const plain = (source: string): string =>
  plainTemplates(ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true));

describe('plainTemplates', () => {
  test('blanks the comments of code in a template, and moves nothing', () => {
    const source = 'const a = html`<p>${n() /* it\'s */} ${// "one"\n n()}</p>`; // it\'s\n';
    const out = plain(source);
    expect(out).toBe("const a = html`<p>${n()           } ${        \n n()}</p>`; // it's\n");
    expect(out.length).toBe(source.length);
  });

  test('blanks the parentheses around a template and a directive, and no others', () => {
    expect(plain('html`${when(on(), (html`<b>${(a() + 1)}</b>`))}`')).toBe(
      'html`${when(on(),  html`<b>${(a() + 1)}</b>` )}`',
    );
    expect(plain('html`${(repeat(list(), (x) => (html`<i>${x}</i>`)))}`')).toBe(
      'html`${ repeat(list(), (x) =>  html`<i>${x}</i>` ) }`',
    );
  });

  test("hides a regular expression's quotes and brackets, and gives them back", () => {
    const source = 'html`<p>${s().replace(/["\'`{(]/g, "-")}</p>`';
    const out = plain(source);
    expect(out).not.toMatch(/["'`{(]\/g|\["/);
    expect(out.length).toBe(source.length);
    expect(asWritten(out)).toBe(source);
  });

  test("leaves markup's own comments, division and code outside a template alone", () => {
    const source = "const r = /'/; html`<!-- a ' --><p>${a() / b() / 2}</p>`; // don't";
    expect(plain(source)).toBe(source);
  });
});
