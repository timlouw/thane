import { expect, test, describe } from 'bun:test';
import { buildAndReadJs } from '../../testing/build-project.js';

// Development builds keep identifiers, so the emitted listener shape can be asserted directly.

describe("A row's events are handled by one listener of the list", () => {
  test('the runtime finds the row, and each handler asks the element it is written on', async () => {
    const source = `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent(() => {
  const rows = signal([{ id: 1, label: 'A' }]);
  const select = (id: number) => {};
  const remove = (id: number) => {};
  const inspect = (id: number) => {};
  return {
    template: html\`
      <table><tbody>
        \${repeat(rows(), (row) => html\`
          <tr>
            <td @click=\${() => inspect(row.id)}>\${row.id}</td>
            <td><a @click=\${() => select(row.id)}>\${row.label}</a></td>
            <td><a @click=\${() => remove(row.id)}><span>x</span></a></td>
          </tr>
        \`, { key: "id" })}
      </tbody></table>
    \`,
  };
});
mount(App);
`;
    const js = await buildAndReadJs(source);
    // The runtime finds the row; a click outside every row ends there
    // (a development build is written on many lines, so match across whitespace)
    expect(js).toMatch(/const _row = __rowOf\(_rs_b\d+, _ct_b\d+, _e\.target\);\s*if \(!_row\)\s*return;/);
    // Each handler asks the element it is written on, reached from the row's element
    const cell = String.raw`_row\.el\.firstElementChild`;
    for (const [element, handler] of [
      [cell, 'inspect'],
      [cell + String.raw`\.nextElementSibling\.firstElementChild`, 'select'],
      [cell + String.raw`\.nextElementSibling\.nextElementSibling\.firstElementChild`, 'remove'],
    ] as const) {
      expect(js).toMatch(
        new RegExp(String.raw`if \(${element}\.contains\(_e\.target\)\) \{\s*${handler}\(row\.id\);\s*return;`),
      );
    }
  });
});
