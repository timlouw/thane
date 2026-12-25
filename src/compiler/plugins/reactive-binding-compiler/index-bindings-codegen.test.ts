import { expect, test, describe } from 'bun:test';
import { buildAndReadJs } from '../../testing/build-project.js';

// Development builds keep identifiers, so the call of the list can be asserted directly.

const app = (list: string): string => `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent(() => {
  const rows = signal([{ id: 1, label: 'A' }]);
  const show = signal(true);
  return {
    template: html\`<ul>${list}</ul>\`,
  };
});
mount(App);
`;

describe('Lists whose bindings read the index have the rows that move refreshed', () => {
  test('a list with an index binding says so', async () => {
    const js = await buildAndReadJs(
      app('${repeat(rows(), (item, index) => html`<li data-i=${index}>${item.label}</li>`, { key: "id" })}'),
    );
    expect(js).toMatch(/__list\(_rs_b\d+, _a_b\d+, __batchRows\(_tc_b\d+, _bind_b\d+\), "id", true\)/);
    // The row holds the index it was last given, which the list compares with
    expect(js).toMatch(/key: item\.id, i: index,/);
  });

  test('a list without an index binding does not', async () => {
    const js = await buildAndReadJs(
      app('${repeat(rows(), (item, index) => html`<li>${item.label}</li>`, { key: "id" })}'),
    );
    expect(js).toMatch(/__list\(_rs_b\d+, _a_b\d+, __batchRows\(_tc_b\d+, _bind_b\d+\), "id"\)/);
    expect(js).not.toMatch(/\bi: index\b/);
  });

  test('a closure-row list takes the index through its update function', async () => {
    const js = await buildAndReadJs(
      app(
        '${repeat(rows(), (item, index) => html`<li>${when(show(), html`<i>${index}</i>`)}${item.label}-${index}</li>`, { key: "id" })}',
      ),
    );
    // the update takes the row's current index
    expect(js).toMatch(/update: \(item, index\) =>/);
    expect(js).toMatch(/__list\(_rs_b\d+, _a_b\d+, __eachRow\(_new_b\d+\), "id", true\)/);
  });
});
