/**
 * A signal's literal first value in the static template: the template holds it as markup that the browser
 * reads back as exactly that value, as text and as an attribute's value, whatever characters it holds.
 */
import { describe, expect, test } from 'bun:test';
import { initialValueMarkup } from '../../utils/html-parser/index.js';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;

const compile = (setup: string, markup: string): string => {
  const source = `import { defineComponent, signal, html } from 'thane';
export const Probe = defineComponent('first-values', () => {
${setup}
  return { template: html\`${markup}\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/first-values-${fileId++}.ts`);
  if (out === null) throw new Error('not compiled');
  return out;
};

/** The component's static template, as the JS template literal holds it */
const templateOf = (js: string): string => js.match(/__tpl = __T\(`((?:[^`\\]|\\.)*)`\)/)?.[1] ?? '';

describe('initialValueMarkup', () => {
  test('plain values are written as they are', () => {
    expect(initialValueMarkup('hello world')).toBe('hello world');
    expect(initialValueMarkup(0)).toBe('0');
    expect(initialValueMarkup(1.5)).toBe('1.5');
    expect(initialValueMarkup(false)).toBe('false');
    expect(initialValueMarkup('')).toBe('');
    expect(initialValueMarkup('it\'s "so"')).toBe('it\'s "so"');
  });

  test('the characters of tags and references are character references', () => {
    expect(initialValueMarkup('<b>x</b>')).toBe('&lt;b&gt;x&lt;/b&gt;');
    expect(initialValueMarkup('a & b')).toBe('a &amp; b');
    expect(initialValueMarkup('&lt;')).toBe('&amp;lt;');
  });

  test('quotes are character references in an attribute value only', () => {
    expect(initialValueMarkup('say "hi"', true)).toBe('say &quot;hi&quot;');
    expect(initialValueMarkup("it's", true)).toBe('it&#39;s');
    expect(initialValueMarkup('<a & b>', true)).toBe('&lt;a &amp; b&gt;');
  });

  test('whitespace the template would collapse is a character reference: only a single space between words stays', () => {
    expect(initialValueMarkup('a b c')).toBe('a b c');
    expect(initialValueMarkup('a  b')).toBe('a&#32; b');
    expect(initialValueMarkup('a   b')).toBe('a&#32;&#32; b');
    expect(initialValueMarkup(' pad ')).toBe('&#32;pad&#32;');
    expect(initialValueMarkup(' ')).toBe('&#32;');
    expect(initialValueMarkup('line\nbreak')).toBe('line&#10;break');
    expect(initialValueMarkup('a\tb\r\n')).toBe('a&#9;b&#13;&#10;');
    expect(initialValueMarkup('a\u00a0b')).toBe('a&#160;b');
  });

  test('what a JS template literal would read is escaped for it', () => {
    expect(initialValueMarkup('back`tick')).toBe('back\\`tick');
    expect(initialValueMarkup('${x}')).toBe('\\${x}');
    expect(initialValueMarkup('C:\\dir')).toBe('C:\\\\dir');
  });

  test('a value markup cannot carry has none: a control character, half a surrogate pair', () => {
    expect(initialValueMarkup('a\0b')).toBeUndefined();
    expect(initialValueMarkup('bell\x07')).toBeUndefined();
    expect(initialValueMarkup('\x7f')).toBeUndefined();
    expect(initialValueMarkup('\ud83d')).toBeUndefined();
    expect(initialValueMarkup('\ud83d\ude00')).toBe('\ud83d\ude00');
  });

  test('every value reads back as itself, once the template literal and then the markup are read', () => {
    // What an HTML parser does to text and to an attribute value: the references this module writes, decoded
    const decode = (markup: string): string =>
      markup
        .replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)))
        .replace(/&(lt|gt|quot|amp);/g, (_m, name: string) => ({ lt: '<', gt: '>', quot: '"', amp: '&' })[name]!);
    // What the template's whitespace step does to its text (see applyTemplateEdits)
    const collapse = (markup: string): string => markup.replace(/\s+/g, ' ');
    const values = ['<p class="a">', "a 'b'  c ", '\n\n', '&amp;&#38;', 'x\ty', ' ', 'a > b && c < d', '`${1}`\\'];
    for (const value of values) {
      for (const attribute of [false, true]) {
        const markup = initialValueMarkup(value, attribute)!;
        const literal = new Function(`return \`${markup}\`;`)() as string;
        expect(decode(collapse(literal))).toBe(value);
        expect(literal).not.toMatch(attribute ? /[<>"']/ : /[<>]/);
      }
    }
  });
});

describe("a signal's literal first value in the template", () => {
  test('text with markup characters is text, where it failed the build', () => {
    const js = compile("  const tag = signal('<b>x</b> & more');", '<p>${tag()}</p>');
    expect(templateOf(js)).toBe('<p><!---->&lt;b&gt;x&lt;/b&gt; &amp; more<!----></p>');
  });

  test('a quote in an attribute value stays in the value, where it ended it', () => {
    const setup = `  const said = signal('say "hi" now');\n  const its = signal("it's");`;
    const js = compile(setup, '<p title=${said()} data-a="${said()}" data-b=\'${its()}\'>${said()} ${its()}</p>');
    expect(templateOf(js)).toBe(
      '<p title="say &quot;hi&quot; now" data-a="say &quot;hi&quot; now" data-b=\'it&#39;s\'>' +
        '<!---->say "hi" now<!----> <!---->it\'s<!----></p>',
    );
  });

  test('whitespace in a value is the value, not the template\u2019s own formatting', () => {
    const setup = "  const wide = signal('a  b');\n  const lines = signal('one\\ntwo');\n  const pad = signal(' x ');";
    const js = compile(setup, '<p title=${wide()}>${wide()}</p><pre>${lines()}</pre><i>${pad()}</i>');
    expect(templateOf(js)).toBe(
      '<p title="a&#32; b"><!---->a&#32; b<!----></p><pre><!---->one&#10;two<!----></pre>' +
        '<i><!---->&#32;x&#32;<!----></i>',
    );
  });

  test('a reference written in a value is its characters, not the character it names', () => {
    const js = compile("  const ent = signal('&lt; &amp;');", '<p>${ent()}</p>');
    expect(templateOf(js)).toBe('<p><!---->&amp;lt; &amp;amp;<!----></p>');
  });

  test('an empty value, and one markup cannot carry, leave the text node the binding writes', () => {
    const js = compile(
      "  const none = signal('');\n  const nul = signal('a\\0b');",
      '<p title=${nul()}>${none()}${nul()}</p>',
    );
    expect(templateOf(js)).toBe('<p title=""><!----> <!----><!----> <!----></p>');
    expect(js).toMatch(/\.data = none\(\) \?\? ''/);
    expect(js).toMatch(/\.data = nul\(\) \?\? ''/);
    expect(js).toMatch(/__at\(\w+, 'title', nul\(\)\)/);
  });

  test('numbers, booleans and plain text are as they were', () => {
    const setup = "  const count = signal(0);\n  const on = signal(true);\n  const name = signal('alice smith');";
    const js = compile(setup, '<p title=${name()} data-on=${on()}>${count()} ${on()} ${name()}</p>');
    expect(templateOf(js)).toBe(
      '<p title="alice smith" data-on="true"><!---->0<!----> <!---->true<!----> <!---->alice smith<!----></p>',
    );
  });
});

/**
 * The first value is the one of the signal the template's name resolves to: the setup's own, else the module's.
 * A signal of the same name inside a function is another signal, and a name the setup declares again without a
 * literal has no first value.
 */
describe('The first value is the one of the signal the name resolves to', () => {
  const compileModule = (module: string, setup: string, parameters = ''): string => {
    const source = `import { computed, defineComponent, signal, html } from 'thane';
${module}
export const Probe = defineComponent('first-value-scope', (${parameters}) => {
${setup}
  return { template: html\`<p>\${count()}</p>\` };
});
`;
    const out = transformDefineComponentSource(source, `/virtual/first-value-scope-${fileId++}.ts`);
    if (out === null) throw new Error('not compiled');
    return out;
  };
  const text = (js: string): string => templateOf(js).replace(/<!---->/g, '');

  test("the setup's signal, not one of its name inside a function of the setup", () => {
    const js = compileModule(
      '',
      `const count = signal(0);
  const other = () => { const count = signal(5); return count; };
  other();`,
    );
    expect(text(js)).toBe('<p>0</p>');
  });

  test("the setup's signal, not one of its name inside a block of the setup", () => {
    const js = compileModule('', `const count = signal(0);\n  { const count = signal(5); count(); }`);
    expect(text(js)).toBe('<p>0</p>');
  });

  test("the module's signal, not one of its name inside a function of the module", () => {
    const js = compileModule(
      `const count = signal(0);\nexport const other = () => { const count = signal(7); return count; };`,
      '',
    );
    expect(text(js)).toBe('<p>0</p>');
  });

  test("the setup's signal over the module's", () => {
    expect(text(compileModule(`const count = signal(1);`, `const count = signal(2);`))).toBe('<p>2</p>');
  });

  test('a name the setup declares again without a literal has no first value', () => {
    // The module's signal holds 3, and none of these is that signal
    for (const setup of [
      `const count = computed(() => 9);`,
      `const count = signal(Math.random());`,
      `const { count } = { count: signal(9) };`,
      `function count() { return 9; }`,
    ]) {
      expect(text(compileModule(`const count = signal(3);`, setup))).toBe('<p> </p>');
    }
    expect(text(compileModule(`const count = signal(3);`, '', '{ props: { count } }: any'))).toBe('<p> </p>');
  });

  test('a signal declared only inside a function has no first value in a template outside it', () => {
    const js = compileModule(`const count = (() => { const count = signal(4); return count; })();`, '');
    expect(text(js)).toBe('<p> </p>');
  });
});
