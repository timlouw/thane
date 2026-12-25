import { expect, test, describe } from 'bun:test';
import { buildAndReadJs } from '../../testing/build-project.js';

// Development builds keep identifiers, so the emitted shape can be asserted directly.

const app = (rowClass: string, trackBy: string): string => `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent(() => {
  const rows = signal([{ id: 1, key: 'a', label: 'A' }]);
  const selected = signal(0);
  return {
    template: html\`
      <table><tbody>
        \${repeat(rows(), (row) => html\`<tr class=\${${rowClass}}><td>\${row.label}</td></tr>\`, { key: ${trackBy} })}
      </tbody></table>
    \`,
  };
});
mount(App);
`;

const count = (js: string, re: RegExp): number => (js.match(re) ?? []).length;

describe('Selection bindings are lifted to one subscription per list', () => {
  test("signal() === item.<key> ? 'on' : 'off' is one __select over the list's rows", async () => {
    const js = await buildAndReadJs(app("selected() === row.id ? 'danger' : ''", '(row) => row.id'));
    // The list subscribes once, in the runtime: no row does
    expect(count(js, /selected\.subscribe\(/g)).toBe(0);
    expect(js).toMatch(
      /_subs\.push\(__select\(_rs_b\d+, selected, \(_el, _on\) => \{\s*_el\.className = _on \? "danger" : "";\s*\}\)\);/,
    );
    // A new row writes the class where it is the selected one; the template holds the other value
    expect(js).toMatch(/if \(selected\(\) === row\.id\)\s+_el\.className = "danger";/);
    // The row's update does not compute it again
    expect(count(js, /"danger"/g)).toBe(2);
  });

  test('the swapped operand order and !== are recognised with the values exchanged', async () => {
    const js = await buildAndReadJs(app("row.id !== selected() ? '' : 'danger'", '(row) => row.id'));
    expect(count(js, /selected\.subscribe\(/g)).toBe(0);
    expect(js).toMatch(/__select\(_rs_b\d+, selected, \(_el, _on\) => \{\s*_el\.className = _on \? "danger" : "";/);
  });

  test('a comparison against a property that is not the trackBy key keeps the per-row subscription', async () => {
    const js = await buildAndReadJs(app("selected() === row.id ? 'danger' : ''", '(row) => row.key'));
    expect(js).not.toContain('__select');
    // Per-row subscription inside the factory (pushed onto the row's cleanups)
    expect(js).toMatch(/_cleanups\.push\(selected\.subscribe\(/);
  });

  test('an expression that is not a two-valued selection keeps the per-row subscription', async () => {
    const js = await buildAndReadJs(app("selected() > row.id ? 'past' : 'future'", '(row) => row.id'));
    expect(js).not.toContain('__select');
    expect(js).toMatch(/_cleanups\.push\(selected\.subscribe\(/);
  });
});
