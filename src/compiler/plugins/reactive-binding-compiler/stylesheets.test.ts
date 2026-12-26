/**
 * A component's `styles` as compiled. A build that runs once writes a stylesheet it knows whole into the app as the
 * page gets it, scoped, and the app has no code that scopes one. Any other stylesheet is scoped as the app runs.
 */
import { describe, expect, test } from 'bun:test';
import { buildAndReadJs } from '../../testing/build-project.js';
import { transformDefineComponentSource } from './index.js';
import type { CompileOptions } from './types.js';

let fileId = 0;

/** The compiled module of `Card`, whose setup returns `styles`, after `before` */
const compile = (before: string, styles: string, options: CompileOptions = { once: true, minify: true }): string => {
  const source = `import { css, defineComponent, html, registerGlobalStyles } from 'thane';
${before}
export const Card = defineComponent(() => ({ template: html\`<p class="pulse">card</p>\`, ${styles} }));
`;
  const out = transformDefineComponentSource(source, `/virtual/styles-${fileId++}.ts`, undefined, options);
  if (out === null) throw new Error('not compiled');
  return out;
};

const FINISHED = `styles: __styles('_card', "._card .pulse{color:red}")`;

describe('a stylesheet the build knows whole is scoped by a build that runs once', () => {
  test('a css template of the setup, in the text the page gets', () => {
    const out = compile('', 'styles: css`.pulse { color: red; }`');
    expect(out).toContain(FINISHED);
    expect(out).not.toContain('__scopeStyles');
  });

  test('a const of the file: its declaration goes', () => {
    for (const styles of ['styles', 'styles: styles', 'styles: look']) {
      const name = styles === 'styles: look' ? 'look' : 'styles';
      const out = compile(`const ${name} = css\`.pulse { color: red; }\`;`, styles);
      expect(out).toContain(FINISHED);
      expect(out).not.toContain(`const ${name}`);
      expect(out).not.toContain('__scopeStyles');
    }
  });

  test('its keyframes get the name of the component, and the class of a renamed one is the short one', () => {
    const selectorMap = { get: (name: string) => (name === 'card' ? 'a-b' : undefined), size: 1 };
    const out = compile('', 'styles: css`@keyframes pulse { to { opacity: 0 } } .pulse { animation: pulse 1s; }`', {
      once: true,
      minify: true,
      selectorMap: selectorMap as unknown as CompileOptions['selectorMap'],
    });
    expect(out).toContain('@keyframes a-b-pulse{to{opacity:0}}.a-b .pulse{animation:a-b-pulse 1s}');
  });

  test('an escape of the template is what the template means by it', () => {
    const out = compile('', String.raw`styles: css${'`'}.pulse::before { content: "\\201C \\"{\\"" }${'`'}`);
    const [, text] = /__styles\('_card', ("(?:[^"\\]|\\.)*")\)/.exec(out)!;
    expect(JSON.parse(text!)).toBe(String.raw`._card .pulse::before{content:"\201C \"{\""}`);
  });

  test('a .css file: the text is in place of the import, and none of the scoping is bundled', async () => {
    const js = await buildAndReadJs(MOUNTED("import cardStyles from './card.css';", 'cardStyles'), {
      extraFiles: { 'src/card.css': KEYFRAMES },
      config: { isProd: true },
    });
    expect(js).toContain('@keyframes _card-pulse{');
    expect(js).toContain('._card .pulse{animation:_card-pulse 1s}');
    // The pattern the scoper finds keyframes with
    expect(js).not.toContain('keyframes\\s');
  });
});

describe('any other stylesheet is scoped as the app runs', () => {
  const scopedInPage = (styles: string): string => `styles: __styles('_card', ${styles}, __scopeStyles)`;

  test('one with a substitution', () => {
    const out = compile("const red = 'red';", 'styles: css`.pulse { color: ${red}; }`');
    expect(out).toContain(scopedInPage('`.pulse{color:${red}}`'));
  });

  test('one that something else reads as it is written', () => {
    const look = 'const look = css`.pulse { color: red; }`;';
    for (const before of [
      `${look}\nregisterGlobalStyles(look);`,
      `export ${look}`,
      `${look}\nexport { look };`,
      `${look}\nexport const Other = defineComponent(() => ({ template: html\`<p>b</p>\`, styles: look }));`,
    ]) {
      const out = compile(before, 'styles: look');
      expect(out).toContain(scopedInPage('look'));
      expect(out).toContain('const look = `.pulse{color:red}`;');
    }
  });

  test('one of another module, of a package, or of a call', () => {
    for (const before of [
      "import { look } from './look.js';",
      "import look from 'looks/card.css';",
      "import look from './not-there.css';",
      'const look = make();',
      'let look = css`.pulse { color: red; }`, more = 1;',
    ]) {
      expect(compile(before, 'styles: look')).toContain(scopedInPage('look'));
    }
  });

  test("a css that is not Thane's", () => {
    const source = `import { css } from 'another';\nimport { defineComponent, html } from 'thane';
export const Card = defineComponent(() => ({ template: html\`<p>card</p>\`, styles: css\`.a { b: c; }\` }));\n`;
    const out = transformDefineComponentSource(source, '/virtual/other-css.ts', undefined, { once: true });
    expect(out).toContain(scopedInPage('css`.a { b: c; }`'));
  });

  test('every one of a build that runs again: development, and a production build that `thane serve` rebuilds', async () => {
    expect(compile('', 'styles: css`.pulse { color: red; }`', {})).toContain('__scopeStyles)');
    const js = await buildAndReadJs(MOUNTED('', `css\`${KEYFRAMES}\``));
    expect(js).toContain('scopeKeyframes');
    expect(js).toContain('@keyframes pulse {');
  });
});

const KEYFRAMES = '@keyframes pulse { from { opacity: 1; } to { opacity: 0.5; } } .pulse { animation: pulse 1s; }';

const MOUNTED = (imports: string, styles: string): string => `
import { css, defineComponent, html, mount } from 'thane';
${imports}
export const Card = defineComponent(() => ({ template: html\`<p class="pulse">card</p>\`, styles: ${styles} }));
mount(Card);
`;
