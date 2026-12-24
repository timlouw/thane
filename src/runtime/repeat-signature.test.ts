/**
 * The `repeat()` marker's signature (markers.ts): its options, `{ key, empty }`, type-check every form the
 * compiler takes, and reject what it does not: a key that is not a property whose value is a string or a
 * number, an option it does not have, and anything but an options object in the third argument.
 *
 * One program holds the markers and a usage file with one call per case, each in its
 * own function; a case's diagnostics are the ones on its lines.
 */
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { typeCases } from '../compiler/testing/type-cases.js';

const VALID: Record<string, string> = {
  'no options': 'repeat(items, row)',
  'a key property': "repeat(items, row, { key: 'id' })",
  'a key property of strings': "repeat(items, row, { key: 'label' })",
  'a key function': 'repeat(items, row, { key: (it, i) => `${it.id}-${i}` })',
  'an html template': 'repeat(items, row, { empty: html`<li>none</li>` })',
  'a key and an html template': "repeat(items, row, { key: 'id', empty: html`<li>none</li>` })",
  'a plain template literal': 'repeat(items, row, { empty: `<li>none</li>` })',
  'a readonly array': 'repeat(frozen, row)',
  'a key function over strings': 'repeat(words, (w) => html`<li>${w}</li>`, { key: (w) => w })',
};
const INVALID: Record<string, string> = {
  'a key function as the third argument': 'repeat(items, row, (it) => it.id)',
  'null as the third argument': 'repeat(items, row, null)',
  'a key that is not a property': "repeat(items, row, { key: 'nope' })",
  'a key whose values are not strings or numbers': "repeat(items, row, { key: 'on' })",
  'an option repeat() does not have': 'repeat(items, row, { trackBy: (it: { id: number }) => it.id })',
  'a function as the empty template': 'repeat(items, row, { empty: (it: { id: number }) => it.id })',
  'a signal as the items': 'repeat(() => items, row)',
};

const cases = Object.entries({ ...VALID, ...INVALID });
const setup = [
  `import { html, repeat } from '${join(import.meta.dir, 'markers.js').replaceAll('\\', '/')}';`,
  "const items = [{ id: 1, label: 'a', on: true }];",
  'const frozen: readonly { id: number; label: string; on: boolean }[] = items;',
  "const words = ['a', 'b'];",
  'const row = (it: { id: number }) => html`<li>${it.id}</li>`;',
];

const errorsOf = typeCases(
  setup,
  cases.map(([name, call]) => [name, `return ${call};`]),
);

describe('the repeat() marker', () => {
  test('every form of the options the compiler takes type-checks', () => {
    expect(errorsOf('setup')).toEqual([]);
    for (const name of Object.keys(VALID)) expect({ [name]: errorsOf(name) }).toEqual({ [name]: [] });
  }, 60_000);

  for (const name of Object.keys(INVALID)) {
    test(`${name} is a type error`, () => {
      expect(
        errorsOf(name)
          .map(({ says }) => says)
          .join('\n'),
      ).toMatch(/not assignable|does not exist|Object literal may only|has no properties in common/);
    }, 60_000);
  }
});
