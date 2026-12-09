/**
 * A value in a row that reads neither the row's item nor a signal (`${label}`, `${shout('go')}`) is the row's
 * to write, like one that reads the item: it was left out of the row, which showed nothing in its place. A value
 * that reads a signal and nothing of the row stays a signal binding. The browser test is in
 * e2e/tests/hardening.spec.ts ("a value in a row that reads neither the item nor a signal").
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;

const compile = (row: string): string => {
  const source = `import { defineComponent, signal, html, repeat } from 'thane';
const PREFIX = 'no.';
const shout = (text: string) => text.toUpperCase();
export const App = defineComponent(() => {
  const items = signal([{ id: 1, name: 'a' }]);
  const count = signal(0);
  const label = 'Edit';
  const off = true;
  return { template: html\`<ul>\${repeat(items(), (item) => html\`${row}\`, { key: 'id' })}</ul>\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/row-constants-${fileId++}.ts`, {
    components: new Map(),
    fragments: new Map(),
  });
  if (out === null) throw new Error('not compiled');
  return out;
};

describe('a value in a row that reads neither the item nor a signal', () => {
  test('as text beside other text, it is written through a marker of its own', () => {
    const out = compile('<li>${PREFIX} ${item.name}</li>');
    expect(out).toContain('__T(`<li><!----> <!----> <!----> <!----></li>`)');
    expect(out).toContain("_c0.data = (_p0 = PREFIX) ?? ''; _c1.data = (_p1 = item.name) ?? '';");
  });

  test("as an element's whole content, it is the element's text", () => {
    const out = compile("<li><b>${shout('go')}</b>${item.name}</li>");
    expect(out).toContain("_e0.textContent = (_p0 = shout('go')) ?? ''");
  });

  test('in an attribute, alone, beside static text and as a property', () => {
    const out = compile('<li title=${label} class="row ${label}"><button disabled=${off}>${item.name}</button></li>');
    expect(out).toContain("if ((_p0 = label) !== '') _e0.setAttribute('title', _p0);");
    expect(out).toContain('_e0.className = _p1 = `row ${label}`;');
    expect(out).toContain('_e1.disabled = _p3 = off;');
  });

  test('a row that holds nothing else is written too', () => {
    const out = compile('<li>${label}</li>');
    expect(out).toContain("_e0.textContent = (_p0 = label) ?? ''");
  });

  test('a value that reads a signal and nothing of the row is a signal binding, as before', () => {
    const out = compile('<li>${item.name} ${count() + 1}</li>');
    expect(out).toContain('count.subscribe(');
    expect(out).not.toMatch(/_p\d+ = count\(\) \+ 1/);
  });
});
