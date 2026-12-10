/**
 * Event modifiers: an unknown one is a build error (THANE015) naming the one it is close to, and `.once`,
 * `.passive` and `.capture` are options of the listener. In a list row they give the row's element a listener of
 * its own, as `.self` and `.stop` do, and as an event the list does not delegate does. `.once` with a guard
 * (`.self`, a key) runs the handler on the first event the guard lets through. The list's one listener runs a
 * row's handlers as the event would reach them: the innermost first, each key guarding its own handler. The browser
 * tests are in e2e/tests/hardening.spec.ts ("event modifiers", "events in list rows").
 */
import { describe, expect, test } from 'bun:test';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;
const NAMES = { components: new Map(), fragments: new Map() };

const compile = (template: string): string => {
  const source = `import { defineComponent, signal, html, when, repeat } from 'thane';
export const App = defineComponent(() => {
  const items = signal([{ id: 1, n: 'a' }]);
  const show = signal(true);
  const go = (x?: unknown) => x;
  return { template: html\`${template}\` };
});
`;
  const out = transformDefineComponentSource(source, `/virtual/event-modifiers-${fileId++}.ts`, NAMES);
  if (out === null) throw new Error('not compiled');
  return out;
};

const listeners = (out: string): string[] => out.match(/addEventListener\([^\n]*/g) ?? [];

describe('an unknown modifier is a build error', () => {
  test('with the modifier it is close to', () => {
    expect(() => compile('<a @click.prevnet=${go}>x</a>')).toThrow(
      'THANE015: `@click.prevnet` has the modifier `prevnet`, which is not an event modifier. Write `@click.prevent`.',
    );
    expect(() => compile('<input @keydown.entr=${go} />')).toThrow('Write `@keydown.enter`.');
    expect(() => compile('<a @click.onc=${go}>x</a>')).toThrow('Write `@click.once`.');
  });

  const MODIFIERS =
    'Use one of the modifiers: prevent, stop, self, once, passive, capture, enter, tab, delete, esc, escape, space, up, down, left, right.';

  test('with the list of modifiers when none is close, and for an empty one', () => {
    expect(() => compile('<a @click.debounce=${go}>x</a>')).toThrow(
      `THANE015: \`@click.debounce\` has the modifier \`debounce\`, which is not an event modifier. ${MODIFIERS}`,
    );
    expect(() => compile('<a @click.=${go}>x</a>')).toThrow(
      `THANE015: \`@click.\` has a \`.\` with no modifier after it. ${MODIFIERS}`,
    );
  });

  test('in a row and a branch too', () => {
    expect(() => compile('<ul>${repeat(items(), (i) => html`<li @click.sotp=${() => go(i)}>x</li>`)}</ul>')).toThrow(
      'Write `@click.stop`.',
    );
    expect(() => compile('${when(show(), html`<a @click.slef=${go}>x</a>`)}')).toThrow('Write `@click.self`.');
  });

  test('.passive with .prevent: a passive listener cannot prevent the default', () => {
    expect(() => compile('<div @wheel.passive.prevent=${go}></div>')).toThrow(
      'THANE015: `@wheel.passive.prevent` asks a passive listener to prevent the default, which a passive listener cannot do. ' +
        'Remove `.passive` or `.prevent`.',
    );
  });
});
describe('.once, .passive and .capture are options of the listener', () => {
  test('at component level, alone or together, with the handler as written', () => {
    expect(listeners(compile('<a @click.once=${go}>x</a><div @scroll.passive.capture=${() => go(1)}></div>'))).toEqual([
      "addEventListener('click', go, { once: true });",
      "addEventListener('scroll', () => go(1), { passive: true, capture: true });",
    ]);
  });

  test('with .prevent and .stop, which run before the handler', () => {
    expect(listeners(compile('<form @submit.prevent.once=${go}></form>'))).toEqual([
      "addEventListener('submit', (_e) => { _e.preventDefault(); (go)(_e); }, { once: true });",
    ]);
  });

  test('in a when() branch', () => {
    expect(listeners(compile('${when(show(), html`<a @click.once=${go}>x</a>`)}'))).toEqual([
      "addEventListener('click', go, { once: true });",
    ]);
  });

  test("in a row: the row's element gets a listener of its own, and the list's container none", () => {
    const out = compile(
      '<ul>${repeat(items(), (i) => html`<li @click.once=${() => go(i)}>${i.n}</li>`, { key: "id" })}</ul>',
    );
    expect(listeners(out)).toEqual(["addEventListener('click', (_e) => { go(i); }, { once: true });"]);
    expect(out).not.toMatch(/_ct_b\d+\.addEventListener/);
  });

  test('a row handler without them is delegated to the container, as before', () => {
    const out = compile(
      '<ul>${repeat(items(), (i) => html`<li @click.prevent=${() => go(i)}>${i.n}</li>`, { key: "id" })}</ul>',
    );
    expect(out).toMatch(/_ct_b\d+\.addEventListener\('click'/);
  });
});

describe("a row's handlers run as listeners on their elements would", () => {
  const row = (markup: string): string =>
    compile('<ul>${repeat(items(), (i) => html`' + markup + '`, { key: "id" })}</ul>');
  /** The listeners a row's elements get of their own (one line of the row's factory holds them all) */
  const own = (out: string): string[] => out.match(/addEventListener\('[\w-]+', \(_e\) => \{[^}]*\}\)/g) ?? [];
  /** The statements of the list's one listener for an event, after it has found the row */
  const delegated = (out: string, event: string): string => {
    const line = out.split('\n').find((l) => new RegExp("_ct_b\\d+\\.addEventListener\\('" + event + "'").test(l));
    if (!line) throw new Error('no delegated ' + event + ' listener');
    return line.slice(line.indexOf('__d;') + 4, line.lastIndexOf('}')).trim();
  };

  test('.stop is a listener on the element, which stops the event before it reaches the list', () => {
    const out = row('<li><button @click.stop=${() => go(i)}>x</button></li>');
    expect(own(out)).toEqual(["addEventListener('click', (_e) => { _e.stopPropagation(); go(i); })"]);
    expect(out).not.toMatch(/_ct_b\d+\.addEventListener/);
  });

  test('an event the list does not delegate is a listener on the element: it may not bubble', () => {
    const out = row('<li><input @focus=${() => go(i)} @my-event=${go} /></li>');
    expect(own(out)).toEqual([
      "addEventListener('focus', (_e) => { go(i); })",
      "addEventListener('my-event', (_e) => { go(_e); })",
    ]);
    expect(out).not.toMatch(/_ct_b\d+\.addEventListener/);
  });

  test('a key is checked before .prevent, and guards its own handler only', () => {
    const out = row('<li><input @keydown.enter.prevent=${() => go(1)} @keydown.esc=${() => go(2)} /></li>');
    expect(delegated(out, 'keydown')).toBe(
      "if (_cell !== null && _cell === _row.firstElementChild && !(_e.key !== 'Enter')) { _e.preventDefault(); go(1); } " +
        "if (_cell !== null && _cell === _row.firstElementChild) { if (_e.key !== 'Escape') return; go(2); return; }",
    );
  });

  test('nested elements: the innermost handler first, the row’s own last, and none ends the listener early', () => {
    const out = row(
      '<li @click=${() => go(1)}><div @click=${() => go(2)}><b @click=${() => { if (i.id) return; go(3); }}>x</b></div><i @click=${() => go(4)}>y</i></li>',
    );
    expect(delegated(out, 'click')).toBe(
      'if (_cell !== null && _cell === _row.firstElementChild && _cell.firstElementChild?.contains(_e.target)) { (() => { if (i.id) return; go(3); })(_e); } ' +
        'if (_cell !== null && _cell === _row.firstElementChild) { go(2); } ' +
        'if (_cell !== null && _cell === _row.firstElementChild.nextElementSibling) { go(4); } ' +
        'go(1);',
    );
  });

  test('handlers that are not nested end the listener, as before', () => {
    const out = row('<li><a @click=${() => go(1)}>x</a><b @click=${() => go(2)}>y</b></li>');
    expect(delegated(out, 'click')).toBe(
      'if (_cell !== null && _cell === _row.firstElementChild) { go(1); return; } ' +
        'if (_cell !== null && _cell === _row.firstElementChild.nextElementSibling) { go(2); return; }',
    );
  });

  test('a handler on or inside an element with a listener of its own is a listener too', () => {
    const out = row(
      '<li><div @click.stop=${() => go(1)} @click=${() => go(2)}><b @click=${() => go(3)}>x</b></div></li>',
    );
    expect(own(out)).toEqual([
      "addEventListener('click', (_e) => { _e.stopPropagation(); go(1); })",
      "addEventListener('click', (_e) => { go(2); })",
      "addEventListener('click', (_e) => { go(3); })",
    ]);
    expect(out).not.toMatch(/_ct_b\d+\.addEventListener/);
  });
});

describe('.once with a guard runs the handler on the first event the guard lets through', () => {
  test('a key: the listener removes itself once the key matches', () => {
    expect(listeners(compile('<input @keydown.enter.once=${go} />'))).toEqual([
      "addEventListener('keydown', function _once(_e) { if (_e.key !== 'Enter') return; this.removeEventListener('keydown', _once); (go)(_e); });",
    ]);
  });

  test('.self in a row, and .capture, which the removal names', () => {
    const out = compile(
      '<ul>${repeat(items(), (i) => html`<li @click.self.once.capture=${() => go(i)}>${i.n}</li>`, { key: "id" })}</ul>',
    );
    expect(listeners(out)).toEqual([
      "addEventListener('click', function _once(_e) { if (_e.target !== _e.currentTarget) return; this.removeEventListener('click', _once, true); go(i); }, { capture: true });",
    ]);
  });
});

describe('the other modifiers', () => {
  test('a key modifier next to a listener option guards on its key only', () => {
    expect(listeners(compile('<input @keydown.esc.capture=${go} />'))).toEqual([
      "addEventListener('keydown', (_e) => { if (_e.key !== 'Escape') return; (go)(_e); }, { capture: true });",
    ]);
  });

  test('in a row, .self is checked before .prevent and .stop, as at component level', () => {
    const out = compile('<ul>${repeat(items(), (i) => html`<li @click.prevent.self=${() => go(i)}>${i.n}</li>`)}</ul>');
    expect(listeners(out)).toEqual([
      "addEventListener('click', (_e) => { if (_e.target !== _e.currentTarget) return; _e.preventDefault(); go(i); });",
    ]);
  });
});
