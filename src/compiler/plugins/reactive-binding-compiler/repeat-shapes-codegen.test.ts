import { expect, test, describe } from 'bun:test';
import { buildAndReadJs } from '../../testing/build-project.js';

// Development builds keep identifiers, so row templates and helper calls can be asserted directly.

const app = (body: string): string => `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent(() => {
  const rows = signal([{ id: 1, label: 'A' }]);
  const show = signal(true);
  const kind = signal('on');
  const pick = (id) => { kind(String(id)); };
  return {
    template: html\`<div>${body}</div>\`,
  };
});
mount(App);
`;

describe('Every repeat() list uses the keyed row path', () => {
  test('a row template with more than one root element is a build error', async () => {
    await expect(
      buildAndReadJs(
        app('<ul>${repeat(rows(), (item) => html`<li>${item.label}</li><li>${item.id}</li>`, { key: "id" })}</ul>'),
      ),
    ).rejects.toThrow(
      'THANE007: A `repeat()` row has 2 root elements, and a row is one element, which the list clones and keeps track of.',
    );
  });

  test('a row that is only a when() is a build error that says so', async () => {
    await expect(
      buildAndReadJs(
        app(
          '<ul>${repeat(rows(), (item) => html`${when(item.id > 1, html`<li>big</li>`, html`<li>small</li>`)}`, { key: "id" })}</ul>',
        ),
      ),
    ).rejects.toThrow(
      'THANE007: A `repeat()` row is only a directive, and a row is one element, which the list clones and keeps track of.',
    );
  });

  test('a row template without an element is a build error', async () => {
    await expect(buildAndReadJs(app('<ul>${repeat(rows(), (item) => html`${item.label}`)}</ul>'))).rejects.toThrow(
      /THANE007/,
    );
  });

  test('rows with no bindings are cloned from a static template', async () => {
    const js = await buildAndReadJs(app('<ul>${repeat(rows(), (_item) => html`<li class="dot">-</li>`)}</ul>'));
    expect(js).toMatch(/__tpl_b\d+ = __T\(`<li class="dot">-<\/li>`\)/);
    expect(js).toMatch(/__list\(/);
    expect(js).not.toMatch(/_w?ri_b\d+ = /);
  });

  test('a row element bound only to a component signal is still bound', async () => {
    const js = await buildAndReadJs(
      app('<ul>${repeat(rows(), (item) => html`<li class=${kind()}>x</li>`, { key: "id" })}</ul>'),
    );
    expect(js).toMatch(/\.className = /);
    expect(js).toMatch(/kind\.subscribe\(/);
    expect(js).not.toMatch(/_w?ri_b\d+ = /);
  });

  test('a list inside a when() branch uses the keyed row path with delegated events', async () => {
    const js = await buildAndReadJs(
      app(
        '${when(show(), html`<ul>${repeat(rows(), (item) => html`<li @click=${() => pick(item.id)}>${item.label}</li>`, { key: "id", empty: html`<li>none</li>` })}</ul>`, html`<p>off</p>`)}',
      ),
    );
    expect(js).toMatch(/__tpl_b\d+ = __T\(`<li><\/li>`\)/);
    // the branch owns the list's subscription, which goes into the branch's own cleanups
    expect(js).toMatch(/\(_c, _subs\) => \{[\s\S]*__list\([\s\S]*_subs\.push\(rows\.subscribe\(/);
    expect(js).not.toMatch(/_w?ri_b\d+ = /);
  });

  test('a list inside when() content uses the keyed row path', async () => {
    const js = await buildAndReadJs(
      app('${when(show(), html`<ul>${repeat(rows(), (item) => html`<li>${item.label}</li>`, { key: "id" })}</ul>`)}'),
    );
    expect(js).toMatch(/__tpl_b\d+ = __T\(`<li><\/li>`\)/);
    expect(js).toMatch(/\(_c, _subs\) => \{[\s\S]*_subs\.push\(rows\.subscribe\(_sh_b\d+, true\)\)/);
    expect(js).not.toMatch(/_w?ri_b\d+ = /);
  });

  // A component-call row (`(item) => Card({ item })`) has no markup and is not subject to the
  // single-root rule; text-binding-codegen.test.ts builds that shape through the real pipeline.
});
