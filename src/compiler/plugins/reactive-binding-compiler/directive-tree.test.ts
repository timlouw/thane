import { describe, expect, test } from 'bun:test';
import { isRow, templatesOf } from './directive-tree.js';
import { processTemplate } from './template-processing.js';

/** The templates of a template, each by its text without marks, with the items of the rows it is in before it */
const inOrder = (template: string): string[] =>
  templatesOf(processTemplate(template, new Map(), { next: 0 })).map(({ of, rows }) =>
    [...rows.map((row) => row.itemVar), `${isRow(of) ? 'row' : 'part'} ${of.template.replace(/<[^>]*>/g, '')}`].join(
      ' ',
    ),
  );

describe('templatesOf', () => {
  test('a template without directives: itself', () => {
    expect(inOrder('<p>own</p>')).toEqual(['part own']);
  });

  test('at each level: when() without an else-branch, then with one, then the lists, each in the order written', () => {
    expect(
      inOrder(
        '<div>own ${repeat(a(), (x) => html`<i>r1</i>`)}${when(b(), html`<i>w1</i>`, html`<i>w2</i>`)}${when(c(), html`<i>c1</i>`)}' +
          '${repeat(a(), (y) => html`<i>r2</i>`)}${when(c(), html`<i>c2</i>`)}</div>',
      ),
    ).toEqual(['part own ', 'part c1', 'part c2', 'part w1', 'part w2', 'x row r1', 'y row r2']);
  });

  test('a template comes before those of its own directives, and they before the next one at its level', () => {
    expect(
      inOrder(
        '${when(a(), html`<i>1 ${when(b(), html`<i>1.1</i>`)}</i>`)}${when(a(), html`<i>2 ${when(b(), html`<i>2.1</i>`)}</i>`)}',
      ),
    ).toEqual(['part ', 'part 1 ', 'part 1.1', 'part 2 ', 'part 2.1']);
  });

  test('the two branches of a when() are one level', () => {
    expect(
      inOrder(
        '${when(a(), html`<i>then ${repeat(l(), (x) => html`<i>r1</i>`)}${when(b(), html`<i>c1</i>`)}</i>`,' +
          ' html`<i>else ${repeat(l(), (y) => html`<i>r2</i>`)}${when(b(), html`<i>c2</i>`)}</i>`)}',
      ),
    ).toEqual(['part ', 'part then ', 'part else ', 'part c1', 'part c2', 'x row r1', 'y row r2']);
  });

  test('the rows a template is in: its own list is the last of a row, and a branch in the row is in it too', () => {
    expect(
      inOrder(
        '${repeat(l(), (x) => html`<li>outer ${when(x.on, html`<b>on</b>`)}<ul>${repeat(x.l, (y) => html`<li>inner</li>`)}</ul></li>`)}',
      ),
    ).toEqual(['part ', 'x row outer ', 'x part on', 'x y row inner']);
  });
});
