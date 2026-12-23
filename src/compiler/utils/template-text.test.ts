import { describe, expect, test } from 'bun:test';
import { applyEdits } from './source-editor.js';
import { whitespaceEdits } from './template-text.js';

const page = (html: string, edges: 'trim' | 'layout' = 'trim'): string =>
  applyEdits(html, whitespaceEdits(html, edges));

describe('whitespaceEdits', () => {
  test('the layout between elements goes, and a space on one line stays', () => {
    expect(page('\n  <p>a</p>\n  <p>b</p> <p>c</p>\n')).toBe('<p>a</p><p>b</p> <p>c</p>');
  });

  test('beside text and beside a value, a line break is a space', () => {
    expect(page('<p>one\n    ${n()}\n    <em>two</em> three</p>')).toBe('<p>one ${n()} <em>two</em> three</p>');
  });

  test('around a value that is all an element holds, there is none', () => {
    expect(page('<p>\n  ${n()}\n</p><p> ${n()} </p>')).toBe('<p>${n()}</p><p>${n()}</p>');
  });

  test('a when() and a list are placed like elements', () => {
    expect(page('<ul>\n  ${repeat(list(), (x) => html`<li>x</li>`)}\n  <li>y</li>\n</ul>')).toBe(
      '<ul>${repeat(list(), (x) => html`<li>x</li>`)}<li>y</li></ul>',
    );
    expect(page('<p>3 items ${when(on(), html`(new)`)}</p>')).toBe('<p>3 items ${when(on(), html`(new)`)}</p>');
  });

  test("a branch keeps the space at its edges that is the sentence's", () => {
    expect(page(' (selected)', 'layout')).toBe(' (selected)');
    expect(page('\n  <b>on</b>\n', 'layout')).toBe('<b>on</b>');
  });

  test('a no-break space, a value, and what a pre or a textarea holds are left as written', () => {
    const html = '<p title="a  b\n c">10\u00a0km</p><pre>a\n  b</pre><textarea>\n  x\n</textarea>';
    expect(page(html)).toBe(html);
  });
});
