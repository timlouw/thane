import { expect, test, describe } from 'bun:test';
import { buildAndReadJs } from '../../testing/build-project.js';

// Development builds keep identifiers, so the emitted row factory can be asserted directly.

const app = (row: string, extra = '', setup = ''): string => `
import { defineComponent, signal, mount } from 'thane';

export const App = defineComponent('test-app', () => {
  const rows = signal([{ id: 1, label: 'A' }]);
  const flag = signal(true);
  const pick = (id) => console.log(id);
  ${setup}
  return {
    template: html\`
      <ul>
        \${repeat(rows(), (item) => html\`${row}\`, { key: "id" })}
      </ul>
      ${extra}
    \`,
  };
});
mount(App);
`;

describe('Rows without cleanups are bound by a standalone function and created in batches', () => {
  test('a row with text, attribute and delegated event bindings', async () => {
    const js = await buildAndReadJs(
      app('<li data-id=${item.id}><button @click=${() => pick(item.id)}>${item.label}</button></li>'),
    );
    // The row binder takes an already-cloned element
    expect(js).toMatch(/const _bind_b\d+ = \(_el, item, _idx\) => \{/);
    // The single-row factory clones, binds and inserts
    expect(js).toMatch(
      /\(item, _idx, _ref\) => \{\s*const _el = _cloneNode\.call\(_tc_b\d+, true\);\s*const _m = _bind_b\d+\(_el, item, _idx\);\s*_insertBefore\.call\(_ct_b\d+, _el, _ref\);\s*return _m;\s*\}/,
    );
    // The reconciler gets the batch helper, built on the same template node
    expect(js).toMatch(/"id",\s*__batchRows\(16, _tc_b\d+, _bind_b\d+, _update_b\d+\)/);
  });

  test('lean rows keep guard state on the record and share one update function', async () => {
    const js = await buildAndReadJs(
      app('<li data-id=${item.id}><span>${item.label}</span> <em>${item.label} (${idx})</em></li>').replace(
        '(item) => html',
        '(item, idx) => html',
      ),
    );
    // No per-row update closure: the record carries the guards, the lazily resolved text node
    // and the comment-marker text nodes, and key is pre-declared so its shape is stable
    expect(js).not.toMatch(/update: \(item2?\) =>/);
    expect(js).toMatch(
      /return \{ el: _el, cleanups: __nc, value: item, key: void 0, p0: _p0, p1: _p1, p2: _p2, p3: _p3, t0: void 0, c0: _c0, c1: _c1 \}/,
    );
    // One update per list, given the current index; it navigates from the row element only
    // inside the guard of a binding that changed, and the text node cache makes that one-time
    expect(js).toMatch(/const _update_b\d+ = \(_m, item, idx\) => \{\s*const _el = _m\.el;\s*if \(/);
    expect(js).not.toMatch(/const _update_b\d+ = [^]*?const _e0 = _el;[^]*?\};\s*const _rc_/);
    expect(js).toMatch(/if \(_m\.p0 !== \(_m\.p0 = item\.id\)\) _el\.setAttribute\("data-id", _m\.p0\)/);
    expect(js).toMatch(
      /\(_m\.t0 \?\?= _el\.firstElementChild\.firstChild\) \? _m\.t0\.nodeValue = _m\.p1 \?\? "" : _el\.firstElementChild\.textContent = _m\.p1 \?\? ""/,
    );
    expect(js).toMatch(/if \(_m\.p3 !== \(_m\.p3 = idx\)\) _m\.c1\.data = _m\.p3/);
    expect(js).toMatch(/__batchRows\(16, _tc_b\d+, _bind_b\d+, _update_b\d+\)/);
    // The text node is the record's `t0`: the row declares no variable for it, which nothing would read
    expect(js).not.toMatch(/\blet _t\d+\b/);
  });

  test('a row with an update function of its own keeps its text node in a variable of the row', async () => {
    const js = await buildAndReadJs(app('<li><b>${item.label}</b>${when(flag(), html`<em>on</em>`)}</li>'));
    expect(js).not.toMatch(/_update_b\d+/);
    expect(js).toMatch(/\blet _t0;/);
    expect(js).toMatch(/\(_t0 \?\?= _e0\.firstChild\) \? _t0\.nodeValue = _p0 \?\? ""/);
  });

  test('a lifted selection binding leaves no guard field on the record', async () => {
    const js = await buildAndReadJs(
      app("<li class=${selected() === item.id ? 'on' : ''}>${item.label}</li>", '', 'const selected = signal(0);'),
    );
    expect(js).toMatch(/return \{ el: _el, cleanups: __nc, value: item, key: void 0, p0: _p0, t0: void 0 \}/);
  });

  test('a row with a nested when() keeps the inline factory and no batching', async () => {
    const js = await buildAndReadJs(app('<li>${item.label}${when(flag(), html`<em>on</em>`)}</li>'));
    expect(js).not.toMatch(/_bind_b\d+/);
    // No list batches, so the batch helper is not bundled
    expect(js).not.toContain('__batchRows');
    expect(js).toMatch(/\(item, _idx, _ref\) => \{\s*const _el = _cloneNode\.call/);
  });
});
