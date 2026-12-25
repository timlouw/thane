/**
 * What the compiled code leaves out because it is known not to be needed: the comparison of a value that a row can
 * never get another one of (its key), the clean-up of rows that own nothing, a function around a condition that only
 * reads a signal, the parameters a binding function does not read, and a second subscription to a signal that a
 * neighbour follows.
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;

const compile = (template: string): string => {
  const source = `import { defineComponent, signal, html, repeat, when } from 'thane';
export const App = defineComponent(() => {
  const items = signal([{ id: 1, name: 'a', tags: ['x'] }]);
  const show = signal(false);
  const n = signal(0);
  return { template: html\`${template}\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/compiled-shapes-${fileId++}.ts`, {
    components: new Map([['Card', { selector: 'x-card' }]]),
    fragments: new Map(),
  });
  if (out === null) throw new Error('not compiled');
  return out;
};

describe("a value in a row that is the row's key", () => {
  const row = (markup: string, options = "{ key: 'id' }"): string =>
    compile(`<ul>\${repeat(items(), (it) => html\`${markup}\`, ${options})}</ul>`);

  test('is written once wherever it stands, for a row shows items of one key', () => {
    const out = row('<li id=${it.id} class=${it.id}><b>${it.id}</b>${it.id} ${it.name}</li>');
    expect(out).toContain("__at(_el, 'id', it.id); _el.className = (it.id) ?? ''; _e1.textContent = it.id ?? '';");
    expect(out).toContain("_ck0.data = it.id ?? '';");
    // The row keeps the name alone, and its update writes nothing else
    const update = out.split('\n').find((line) => line.includes('const _update_b0'))!;
    expect(update).toContain('it.name');
    expect(update).not.toContain('it.id');
    expect(out).toMatch(/return \{ el: _el, value: it, key: it\.id, update: _update_b0, p0: _p0, c0: _c0 \};/);
  });

  test('a row that shows nothing else has an update that does nothing', () => {
    expect(row('<li>${it.id}</li>')).toContain('const _update_b0 = () => {};');
  });

  test('an expression of it is compared and written like any other value', () => {
    expect(row('<li>${it.id + 1}</li>')).toContain('if (_m.p0 !== (_m.p0 = it.id + 1))');
  });

  test('a field is not what a key function reads with others, nor the key of a list without one', () => {
    for (const options of ['{ key: (it) => it.name + it.id }', '{}']) {
      expect(row('<li>${it.id}</li>', options)).toContain('if (_m.p0 !== (_m.p0 = it.id))');
    }
  });
});

describe('what a list ends', () => {
  const ends = /_subs\.push\(\(\) => __endRows\(_rs_b\d+\)\);/;
  const list = (row: string): string => compile(`<ul>\${repeat(items(), (it) => ${row}, { key: 'id' })}</ul>`);

  test('rows that own something: a branch, a subscription of their own, a child', () => {
    for (const row of [
      'html`<li>${when(show(), html`<b>x</b>`)}</li>`',
      'html`<li>${it.name + n()}</li>`',
      'html`<li>${Card({ label: it.name })}</li>`',
      'Card({ label: it.name })',
    ]) {
      const out = list(row);
      expect(out).toMatch(ends);
      expect(out).toMatch(/\bcleanups: /);
    }
  });

  test('rows that own nothing have no cleanups, and the component does not go through them', () => {
    for (const row of ['html`<li>${it.name}</li>`', 'html`<li @click=${() => n(it.id)}>${it.name}</li>`']) {
      expect(list(row)).not.toMatch(/__endRows|cleanups/);
    }
  });
});

describe('the condition of a when()', () => {
  test('that only reads a signal is that signal; any other is a function', () => {
    const conditionOf = (when: string): string =>
      /__bindIf\(_ws_b0, _w[me]_b0, (.*?), `<b>/.exec(compile(`<div>\${when(${when}, html\`<b>a</b>\`)}</div>`))![1]!;
    expect(conditionOf('show()')).toBe('[show], show');
    expect(conditionOf('!show()')).toBe('[show], () => !show()');
    expect(conditionOf('show() && n() > 1')).toBe('[show, n], () => show() && n() > 1');
  });

  test('its second branch asks the opposite', () => {
    const out = compile('<div>${when(show(), html`<b>a</b>`, html`<i>b</i>`)}</div>');
    expect(out).toContain('__bindIf(_ws_b0, _wm_b0, [show], show, `<b>a</b>`, () => {})');
    expect(out).toContain('__bindIf(_wm_b0, _we_b0, [show], () => !(show()), `<i>b</i>`, () => {})');
  });
});

describe('the parameters of a binding function', () => {
  const parameters = (template: string): string | undefined => /__b: (\([^)]*\)) =>/.exec(compile(template))?.[1];

  test('end with the last one it reads', () => {
    expect(parameters('<p>${n()}</p>')).toBe('(_ctx, _ns, _subs)');
    expect(parameters('<button @click=${() => n(1)}>x</button>')).toBe('(_ctx, _ns)');
  });

  test('a component that binds nothing has no such function', () => {
    expect(parameters('<p>text</p>')).toBeUndefined();
  });
});

describe('expressions that read the same signals', () => {
  /** The writes of each update function, by the names of what they bind, and the signals it subscribes to */
  const updates = (template: string): string[] => {
    const out = compile(template);
    return [...out.matchAll(/const (_upd_\w+) = \(\) => \{(.*)\};\n/g)].map(([, name, body]) => {
      const writes = [...body!.matchAll(/!== \(_pv_\w+ = (.*?)\)\) _/g)].map((write) => write[1]);
      const signals = [...out.matchAll(new RegExp(`(\\w+)\\.subscribe\\(${name}, true\\)`, 'g'))].map((one) => one[1]);
      return `${writes.join(', ')} on ${signals.join(' ')}`;
    });
  };

  test('and stand next to each other share one function, and one subscription to each signal', () => {
    expect(updates('<p title=${n() + 1} class:odd=${n() % 2}>${n() * 2} ${n() * 3}</p>')).toEqual([
      'n() + 1, n() % 2, n() * 2, n() * 3 on n',
    ]);
    expect(updates('<p title=${n() + items().length}>${items().length - n()}</p>')).toEqual([
      'n() + items().length, items().length - n() on n items',
    ]);
  });

  test('and stand apart keep their places: the first writes go in the order of the template', () => {
    expect(updates('<p title=${n() + 1} lang=${items().length} id=${n() + 2}>a</p>')).toEqual([
      'n() + 1 on n',
      'items().length on items',
      'n() + 2 on n',
    ]);
  });

  test('share the first run too, and each keeps its own guard', () => {
    const out = compile('<p title=${n() + 1}>${n() * 2}</p>');
    expect(out.match(/_upd_b0_0\(\);/g)).toHaveLength(1);
    expect(out).toContain("let _pv_b0_0 = '', _pv_b1_1;");
  });
});
