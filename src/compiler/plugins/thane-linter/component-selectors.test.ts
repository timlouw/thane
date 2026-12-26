/**
 * THANE438 (component-selector): a selector or a class that means a component's element and is not its name (nor
 * `:host`, in the component's own stylesheet) is reported where it stands, a `.css` file included. Each case is a
 * project of its own, checked as `thane check` checks it.
 */
import { describe, expect, test } from 'bun:test';
import { checkFiles } from '../../testing/examples.js';

const DOCS = '  docs: https://github.com/thanejs/thane/blob/master/docs/lint-rules.md#thane438';
const diagnostic = (where: string, message: string, fix: string): string =>
  `${where}: ${message}\n  fix: ${fix}\n${DOCS}`;

const component = (name: string, template: string, styles?: string, imports = ''): string =>
  `import { defineComponent, html, css, when } from 'thane';\n${imports}\n` +
  `export const ${name} = defineComponent(() => ({ template: html\`${template}\`${styles === undefined ? '' : `, styles: css\`${styles}\``} }));\n` +
  'export const kept = [css, when];\n';

/** What the check prints for a Page with `template` and `styles`, which places the component in alert.ts */
const page = (template: string, styles: string, files: Record<string, string> = {}): Promise<string> =>
  checkFiles({
    'src/main.ts': "import { mount } from 'thane';\nimport { Page } from './page.js';\nmount(Page);\n",
    'src/page.ts': component(
      'Page',
      template,
      styles,
      "import { Alert, Header } from './alert.js';\nexport { Alert, Header };",
    ),
    'src/alert.ts':
      component('Alert', '<p role="alert">Saved</p>') +
      'export const Header = defineComponent(() => html`<b>Shop</b>`);\n',
    ...files,
  });

const PLACED = '${Alert()}${Header()}';

describe("the build's own class", () => {
  test('in a stylesheet is an error, at the class', async () => {
    const styles = ' p > ._alert:hover, ._gone { color: red } @media print { ._alert { color: red } } ';
    const printed = await page(PLACED, styles);
    expect(printed.split('\n').filter((line) => line.includes('THANE438'))).toHaveLength(2);
    expect(printed).toContain(
      diagnostic(
        `src/page.ts:4:${component('Page', PLACED, styles).split('\n')[2]!.indexOf('._alert') + 1} - error THANE438`,
        '`._alert` is the class the build gives the element of `Alert`, and production has another.',
        "Write the element's name, `alert { … }`, or `:host` in the component's own stylesheet.",
      ),
    );
  }, 60000);

  test('in a template is an error, written whole or as class:name', async () => {
    const printed = await page(
      `<p class="note _alert">x</p><p class:_header=\${true}>y</p>${PLACED}`,
      'p { color: red }',
    );
    expect(printed).toContain(
      'error THANE438: The class `_alert` is the one the build gives the element of `Alert`: its styles would apply here.\n  fix: Give the class another name.',
    );
    expect(printed).toContain('error THANE438: The class `_header` is');
    expect(printed.split('THANE438')).toHaveLength(3);
  }, 60000);

  test('a class with an underscore that is no component’s is the app’s own', async () => {
    expect(await page(`<p class="_note">x</p>${PLACED}`, '._note { color: red } .x_alert { color: red }')).toBe('');
  }, 60000);
});

describe("a component's element in a parent's stylesheet", () => {
  test('its name passes, and `<header->` for a component with the name of an element', async () => {
    expect(await page(PLACED, 'alert { border: 1px solid } alert:hover, p + header- { color: red }')).toBe('');
  }, 60000);

  test('a class or an element that no template has is a warning, and role="alert" is no class', async () => {
    const printed = await page(PLACED, '.alert { color: red } header { color: red }');
    expect(printed).toContain(
      'warning THANE438: `.alert` matches nothing: no template here has it, and `Alert` is the element `<alert>`.\n' +
        "  fix: Write the element's name: `alert { … }`.",
    );
    expect(printed).toContain(
      'warning THANE438: `header` matches nothing: no template here has it, and `Header` is the element `<header->`.\n' +
        "  fix: Write the element's name: `header- { … }`.",
    );
    expect(printed.split('THANE438')).toHaveLength(3);
  }, 60000);

  test("a class or an element of the parent's template, of a string in it, or of the component's own passes", async () => {
    const styles = '.alert { color: red } header { color: red }';
    expect(await page(`<header class="alert">x</header>${PLACED}`, styles)).toBe('');
    expect(await page(`<header class=\${Math.random() > 1 ? 'alert' : 'x'}>x</header>${PLACED}`, styles)).toBe('');
    expect(
      await page(PLACED, styles, {
        'src/alert.ts':
          component('Alert', '<p class="alert">Saved</p>') +
          'export const Header = defineComponent(() => html`<header>Shop</header>`);\n',
      }),
    ).toBe('');
  }, 60000);

  test('a component that the file does not place is not looked for', async () => {
    expect(await page('<p>x</p>', '.alert { color: red } header { color: red }')).toBe('');
  }, 60000);
});

describe("the component's own element in its own stylesheet", () => {
  const alone = (template: string, styles: string): Promise<string> =>
    page(PLACED, '', {
      'src/alert.ts': component('Alert', template, styles, "export { Header } from './header.js';"),
      'src/header.ts': component('Header', '<b>Shop</b>'),
    });

  test('is a warning that names :host', async () => {
    expect(
      await alone('<p>Saved</p>', ' alert { color: red } :host { color: red } [role=alert] { color: red }'),
    ).toContain(
      'warning THANE438: `alert` in the stylesheet of `Alert` itself is one inside this element, and never the element.\n' +
        "  fix: Write `:host { … }` for the component's own element.",
    );
  }, 60000);

  test('passes where the component places itself', async () => {
    expect(await alone('<p>${when(Math.random() > 1, () => Alert())}</p>', 'alert { color: red }')).not.toContain(
      'THANE438',
    );
  }, 60000);
});

test('a `.css` file is read where it is imported, and the place is its own', async () => {
  const printed = await checkFiles({
    'src/main.ts':
      "import { mount } from 'thane';\nimport styles from './page.css';\nimport { Page } from './page.js';\nimport { registerGlobalStyles } from 'thane';\nregisterGlobalStyles(styles);\nmount(Page);\n",
    'src/page.css': '/* ._page { } */\np { color: red }\n\n  ._page { color: red }\n',
    'src/page.ts': component('Page', '<p>x</p>'),
    'src/css.d.ts': "declare module '*.css' { const text: string; export default text; }\n",
  });
  expect(printed).toContain('src/page.css:4:3 - error THANE438: `._page` is the class the build gives');
  expect(printed.split('THANE438')).toHaveLength(2);
}, 60000);
