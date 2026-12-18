import { expect, test, describe } from 'bun:test';
import { buildAndReadJs as buildProjectAndReadJs, PROD_BUILD } from '../../testing/build-project.js';

/** Production build of a fixture, returning the emitted JavaScript. */
const buildAndReadJs = (source: string): Promise<string> => buildProjectAndReadJs(source, { config: PROD_BUILD });

// ============================================================================
// Tests — dynamic `class` written through `className` instead of the runtime's attribute write
// ============================================================================

describe('Attribute bindings written through DOM properties', () => {
  test('class bindings on HTML elements use className in rows and at component level', async () => {
    const source = `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent('test-app', () => {
  const items = signal([{ id: 1, label: 'A' }]);
  const selected = signal(0);
  const tone = signal('calm');
  return {
    template: html\`
      <div class=\${tone()}>
        <table><tbody>
          \${repeat(items(), (item) => html\`<tr class=\${selected() === item.id ? 'danger' : ''}><td>\${item.label}</td></tr>\`, { key: "id" })}
        </tbody></table>
      </div>
    \`,
  };
});
mount(App);
`;
    const js = await buildAndReadJs(source);
    // Component-level signal binding: el.className = value in the subscription (the template holds the first value)
    expect(js).toMatch(/subscribe\(\(?([\w$]+)\)?\s*=>\s*\{\s*[\w$]+\.className\s*=\s*\1\b/);
    // Row binding: the guarded write `… && (el.className = _p)` (the guard variable holds the
    // evaluated `selected() === item.id ? 'danger' : ''`)
    expect(js).toMatch(/\.className\s*=\s*[\w$]+\)/);
    expect(js).not.toMatch(/\([\w$]+,\s*"class",/);
  });

  test('class bindings inside <svg> keep the attribute write because SVG className is read-only', async () => {
    const source = `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent('test-app', () => {
  const tone = signal('calm');
  return {
    template: html\`
      <svg viewBox="0 0 10 10"><g class=\${tone()}><rect width="1" height="1"></rect></g></svg>
    \`,
  };
});
mount(App);
`;
    const js = await buildAndReadJs(source);
    expect(js).toMatch(/\b[\w$]+\([\w$]+,\s*"class",/);
    // (the runtime's mount teardown also assigns className, so match the binding shape only)
    expect(js).not.toMatch(/\.className\s*=\s*[\w$]+\(\)/);
  });

  test('attributes other than class keep the attribute write', async () => {
    const source = `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent('test-app', () => {
  const url = signal('/a');
  return {
    template: html\`
      <a href=\${url()}>link</a>
    \`,
  };
});
mount(App);
`;
    const js = await buildAndReadJs(source);
    expect(js).toMatch(/\b[\w$]+\([\w$]+,\s*"href",/);
    expect(js).not.toMatch(/\.href\s*=/);
  });

  test('class and value: null and undefined are written as no text, unless the expression is plainly text', async () => {
    const source = `
import { defineComponent, signal, mount } from 'thane';

type Row = { id: number; look?: string };
export const App = defineComponent('test-app', () => {
  const items = signal<Row[]>([{ id: 1 }]);
  const tone = signal<string | undefined>(undefined);
  const name = signal<string | null>(null);
  const on = signal(false);
  return {
    template: html\`
      <div class=\${tone()}>
        <p class=\${on() ? tone() : undefined}>a</p>
        <p class=\${on() ? 'lit' : 'dim'}>b</p>
        <p class="tone \${tone()}">c</p>
        <input value=\${name()} />
        <ul>\${repeat(items(), (item) => html\`<li class=\${item.look}>\${item.id}</li>\`, { key: "id" })}</ul>
      </div>
    \`,
  };
});
mount(App);
`;
    const js = await buildAndReadJs(source);
    // The signal alone (at first and when it changes), the conditional that can give undefined, and the row's
    // item (when the row is made and when it changes): `?? ""`
    expect(js).toMatch(/subscribe\(\(?([\w$]+)\)?\s*=>\s*\{\s*[\w$]+\.className\s*=\s*\1\s*\?\?\s*""/);
    expect(js.match(/\.className\s*=\s*[^;,}]*?\?\?\s*""/g)?.length).toBe(5);
    expect(js).toMatch(/\.value\s*=\s*[\w$]+\s*\?\?\s*""/);
    // A conditional of two texts, and text with a value in it, are text: the plain write
    expect(js.match(/\.className\s*=/g)?.length).toBeGreaterThanOrEqual(5);
  });
});
