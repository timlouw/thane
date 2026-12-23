import { expect, test, describe } from 'bun:test';
import { buildAndReadJs } from '../../testing/build-project.js';

// Development builds keep identifiers, so writes and templates can be asserted directly.

const componentApp = (markup: string): string => `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent(() => {
  const kind = signal('primary');
  const size = signal('lg');
  const css = signal('color: red');
  const url = signal('/a.png');
  return {
    template: html\`<div>${markup}</div>\`,
  };
});
mount(App);
`;

const rowApp = (row: string): string => `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent(() => {
  const rows = signal([{ id: 1, kind: 'a', color: 'red', label: 'A' }]);
  return {
    template: html\`<ul>\${repeat(rows(), (item) => html\`${row}\`, { key: "id" })}</ul>\`,
  };
});
mount(App);
`;

const componentTemplate = (js: string): string => js.match(/__tpl = __T\(`([^`]*)`\)/)?.[1] ?? '';
const rowTemplate = (js: string): string => js.match(/__tpl_b\d+ = __T\(`([^`]*)`\)/)?.[1] ?? '';

describe('One attribute grammar', () => {
  test('static text around an expression is kept, at component level', async () => {
    const js = await buildAndReadJs(componentApp('<p class="btn ${kind()} ${size()}">x</p>'));
    expect(js).toMatch(/\(_pv_b\d+_0 = `btn \$\{kind\(\)\} \$\{size\(\)\}`\)\)\s+_b\d+\.className = _pv_b\d+_0/);
    // both signals drive the one binding
    expect(js).toMatch(/kind\.subscribe\(/);
    expect(js).toMatch(/size\.subscribe\(/);
    expect(componentTemplate(js)).toMatch(/<p class="">x<\/p>/);
  });

  test('style=${expr} writes cssText; style="prop: ${expr}" binds the property', async () => {
    const js = await buildAndReadJs(componentApp('<p style=${css()}>x</p><i style="color: ${kind()}">y</i>'));
    expect(js).toMatch(/\.style\.cssText = css\(\)/);
    expect(js).toMatch(/\.style\.color = kind\(\)/);
  });

  test('static text next to a style expression stays part of the value it belongs to', async () => {
    const js = await buildAndReadJs(
      componentApp('<i style="width: ${size()}px; margin: ${kind()}px ${size()}em; color: ${kind()}">y</i>'),
    );
    expect(js).toContain('`${size()}px`');
    expect(js).toContain('`${kind()}px ${size()}em`');
    // a value that is only the expression keeps the plain write
    expect(js).toMatch(/\.style\.color = kind\(\)/);
    expect(js).not.toMatch(/\.style\.width = size\(\)/);
  });

  test('inside rows a mixed class and a style with static text are one binding each', async () => {
    const js = await buildAndReadJs(
      rowApp('<li class="row ${item.kind}" style="color: ${item.color}"><b style=${item.color}>${item.label}</b></li>'),
    );
    expect(js).toMatch(/\.className = _p\d+ = `row \$\{item\.kind\}`/);
    expect(js).toMatch(/\.style\.cssText = _p\d+ = `color: \$\{item\.color\}`/);
    expect(js).toMatch(/\.style\.cssText = _p\d+ = item\.color/);
    expect(rowTemplate(js)).toBe('<li class=""><b></b></li>');
  });

  test('a ":"-prefixed attribute is rejected at build time', async () => {
    await expect(buildAndReadJs(componentApp('<img :src=${url()} />'))).rejects.toThrow(/THANE006/);
  });

  test('so is a value bound to an `on…` attribute, which the browser would run as a script', async () => {
    await expect(buildAndReadJs(componentApp('<button onclick=${kind()}>Go</button>'))).rejects.toThrow(
      'THANE006: `onclick=${…}` binds no handler: the browser runs the text of this attribute as a script.',
    );
    await expect(buildAndReadJs(componentApp('<button onClick=${() => size()}>Go</button>'))).rejects.toThrow(
      /THANE006: `onClick=\$\{…\}` binds no handler/,
    );
    await expect(buildAndReadJs(componentApp('<img src="a.png" onerror="report(${size()})" />'))).rejects.toThrow(
      /THANE006: `onerror=\$\{…\}` binds no handler/,
    );
    await expect(
      buildAndReadJs(componentApp('<ul>${repeat([1, 2], (n) => html`<li onmouseover=${n}>${n}</li>`)}</ul>')),
    ).rejects.toThrow(/THANE006: `onmouseover=\$\{…\}` binds no handler/);
    // An attribute with no value bound to it is the app's own text, and an event binding is one
    const js = await buildAndReadJs(
      componentApp('<button onclick="history.back()" @click=${() => size()} once=${kind()}>Go</button>'),
    );
    expect(componentTemplate(js)).toBe('<div><button onclick="history.back()" once="primary">Go</button></div>');
    expect(js).toContain('__at(_b0, "once", v)');
  });

  test("so are Lit's `.` and `?` prefixes, in a component's template, a row and a branch", async () => {
    await expect(buildAndReadJs(componentApp('<input .value=${kind()} />'))).rejects.toThrow(
      /THANE006: `\.value` is not a binding/,
    );
    await expect(buildAndReadJs(componentApp('<button ?disabled=${kind() === ""}>Go</button>'))).rejects.toThrow(
      /THANE006: `\?disabled` is not a binding/,
    );
    await expect(
      buildAndReadJs(componentApp('<ul>${repeat([1, 2], (n) => html`<li ?hidden=${n > 1}>${n}</li>`)}</ul>')),
    ).rejects.toThrow(/THANE006: `\?hidden` is not a binding/);
    await expect(buildAndReadJs(componentApp('${when(kind(), html`<input .value=${size()} />`)}'))).rejects.toThrow(
      /THANE006: `\.value` is not a binding/,
    );
  });
});
