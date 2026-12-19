/**
 * Two-way bindings and class toggles. `bind:value=${name}` is the `value` property's binding and an `input`
 * listener that writes the signal (`change` on a `<select>`); `bind:checked=${on}` is the `checked` property's and
 * a `change` listener. `class:name=${condition}` toggles one class. Neither is an attribute of the static template.
 * Any other `bind:`, and a `class:` without a condition, are build errors (THANE017). The browser tests are in
 * e2e/tests/hardening.spec.ts ("bind: and class:").
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;

const compile = (template: string): string => {
  const source = `import { defineComponent, signal, html, repeat } from 'thane';
export const App = defineComponent(() => {
  const name = signal('a');
  const agree = signal(false);
  const items = signal([{ id: 1, on: true, label: signal('x') }]);
  const go = () => agree(true);
  return { template: html\`${template}\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/bind-${fileId++}.ts`, {
    components: new Map(),
    fragments: new Map(),
  });
  if (out === null) throw new Error('not compiled');
  return out;
};

describe('bind:value and bind:checked', () => {
  test("an input's value: the property follows the signal, and input events write it", () => {
    const out = compile('<input bind:value=${name} />');
    expect(out).toContain('const __tpl = __T(`<input />`);');
    expect(out).toContain("_b0.value = (name()) ?? '';");
    expect(out).toContain("addEventListener('input', (_e) => name(_e.target.value));");
  });

  test("a checkbox's checked, and a select's value, are written on change; a quoted value is the same", () => {
    const out = compile(
      '<input type="checkbox" bind:checked="${agree}" /><select bind:value=${name}><option>a</option></select>',
    );
    expect(out).toContain("addEventListener('change', (_e) => agree(_e.target.checked));");
    expect(out).toContain("addEventListener('change', (_e) => name(_e.target.value));");
    expect(out).toContain('`<input type="checkbox" /><select><option>a</option></select>`');
  });

  test('a textarea, and a signal of a row (the Signal<Signal<T>[]> pattern)', () => {
    expect(compile('<textarea bind:value=${name}></textarea>')).toContain(
      "addEventListener('input', (_e) => name(_e.target.value));",
    );
    const row = compile('<ul>${repeat(items(), (it) => html`<li><input bind:value=${it.label} /></li>`)}</ul>');
    expect(row).toMatch(/it\.label\(_e\.target\.value\)/);
  });

  test("a row's binding writes the row's signal from the list's own listener, where the event is `_e` already", () => {
    const row = compile('<ul>${repeat(items(), (it) => html`<li><input bind:value=${it.label} /></li>`)}</ul>');
    expect(row).toContain('{ it.label(_e.target.value); }');
    // `const _e = _e` reads itself before it is set: the listener would throw on every event
    expect(row).not.toContain('const _e = _e');
  });

  test('a handler for the same event beside a binding: both run, the binding first wherever it is written', () => {
    const WRITE = "addEventListener('input', (_e) => name(_e.target.value));";
    for (const tag of ['<input bind:value=${name} @input=${go} />', '<input @input=${go} bind:value=${name} />']) {
      const out = compile(tag);
      expect(out).toContain('const __tpl = __T(`<input />`);');
      expect(out).toContain(WRITE);
      expect(out).toContain("addEventListener('input', go);");
      expect(out.indexOf(WRITE)).toBeLessThan(out.indexOf("addEventListener('input', go);"));
    }
    const box = compile('<input type="checkbox" @change=${go} bind:checked=${agree} />');
    expect(box.indexOf("addEventListener('change', (_e) => agree(_e.target.checked));")).toBeLessThan(
      box.indexOf("addEventListener('change', go);"),
    );
    // In a row both are in the list's listener, in that order
    const row = compile(
      '<ul>${repeat(items(), (it) => html`<li><input @input=${go} bind:value=${it.label} /></li>`)}</ul>',
    );
    expect(row.indexOf('it.label(_e.target.value)')).toBeLessThan(row.indexOf('go(_e)'));
    expect(row.indexOf('it.label(_e.target.value)')).not.toBe(-1);
  });

  test('an attribute written twice is THANE009: a browser keeps the first, and the other binding would be lost', () => {
    const TWICE = (name: string, tag: string, fix: string): string =>
      `THANE009: \`${name}\` is written twice on \`<${tag}>\`: a browser keeps the first and drops the other. ${fix}`;
    expect(() => compile('<input @input=${go} @input=${name("")} />')).toThrow(
      TWICE('@input', 'input', 'Write one `@input`, with a handler that does both.'),
    );
    const VALUE = TWICE('value', 'input', 'Write it once: `bind:value=${signal}` is the `value` binding too.');
    expect(() => compile('<input value=${name()} bind:value=${name} />')).toThrow(VALUE);
    expect(() => compile('<input bind:value=${name} value="x" />')).toThrow(VALUE);
    expect(() => compile('<input bind:value=${name} bind:value=${name} />')).toThrow(VALUE);
    expect(() => compile('<input type="checkbox" checked bind:checked=${agree} />')).toThrow(
      TWICE('checked', 'input', 'Write it once: `bind:checked=${signal}` is the `checked` binding too.'),
    );
    expect(() => compile('<p class="a" class="b">x</p>')).toThrow(TWICE('class', 'p', 'Write it once.'));
    expect(() => compile('<p class:on=${agree()} class:on=${!agree()}>x</p>')).toThrow(
      TWICE('class:on', 'p', 'Write it once.'),
    );
    // Two listeners of one event that are not the same attribute are two listeners
    expect(compile('<input @input=${go} @input.stop=${go} />')).toContain("addEventListener('input', go);");
  });

  test('any other bind: is THANE017', () => {
    expect(() => compile('<input bind:text=${name} />')).toThrow(
      'THANE017: `bind:text` on `<input>` is not a two-way binding. Use `bind:value=${signal}` or `bind:checked=${signal}`, the two there are.',
    );
  });
});

describe('class:name', () => {
  test('toggles its class as the condition changes, next to the static classes', () => {
    const out = compile('<p class="field" class:invalid=${name() === ""} class:on=${agree()}>x</p>');
    expect(out).toContain('const __tpl = __T(`<p class="field">x</p>`);');
    expect(out).toContain("classList.toggle('on', !!(agree()))");
    expect(out).toMatch(/classList\.toggle\('invalid', !!\(_pv_\w+\)\)/);
  });

  test('in a row', () => {
    const out = compile(
      '<ul>${repeat(items(), (it) => html`<li class:on=${it.on}>${it.id}</li>`, { key: "id" })}</ul>',
    );
    expect(out).toContain('const __tpl_b0 = __T(`<li></li>`);');
    expect(out).toMatch(/classList\.toggle\('on', !!\(/);
  });

  test('without a condition, THANE017', () => {
    expect(() => compile('<p class:on>x</p>')).toThrow(
      'THANE017: `class:on` on `<p>` has no condition. Write `class:on=${condition}`.',
    );
  });
});
