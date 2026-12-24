/**
 * The `when()` marker's signature (markers.ts): a condition with one or two templates, and an async computed
 * itself with what it shows once it has loaded and its options, `{ loading, failed }`. Each form the compiler
 * takes type-checks, a function as the second argument receives what the form gives it, and what the compiler
 * does not take is a type error at the argument that is wrong, in TypeScript's own words for that argument.
 *
 * One program holds the markers and a usage file with one call per case, each in its own function; a case's
 * diagnostics are the ones on its lines.
 */
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { typeCases } from '../compiler/testing/type-cases.js';

const VALID: Record<string, string> = {
  'a condition and a template': 'when(open(), html`<p>a</p>`)',
  'a condition and two templates': 'when(open(), html`<p>a</p>`, html`<p>b</p>`)',
  'a value without null for the function': 'when(n(), (value) => html`${value.toFixed(1)}`)',
  'a signal that may be missing': 'when(found, (signal) => html`${signal()}`)',
  'an async computed and a template': 'when(user, html`<p>${user()?.name}</p>`)',
  'an async computed and its options':
    'when(user, html`<p>a</p>`, { loading: html`<p>…</p>`, failed: html`<p>no</p>` })',
  'either option alone, and none':
    'when(user, html`a`, { loading: html`b` }) && when(user, html`a`, { failed: `c` }) && when(user, html`a`, {})',
  'what it loaded for the function: the value without the undefined of the first load':
    'when(user, (u) => html`<p class:stale=${user.loading()}>${u.name} ${String(user.error())}</p>`)',
  'the function is given the value, not the computed': 'when(user, (u) => html`${take(u)}`)',
  'a loaded null is a value the function reads': 'when(nullable, (u) => html`${u?.name}`, { loading: html`…` })',
  'a loaded undefined is one too': 'when(optional, (u) => html`${u?.name}`)',
  'an async computed that may be missing is a condition': 'when(missing, (u) => html`${u()?.name}`)',
};
const INVALID: Record<string, [call: string, at: string, says: RegExp]> = {
  'a signal itself': ['when(open, html`a`)', 'open', /not assignable to parameter of type 'never'/],
  'an option when() does not have': [
    'when(user, html`a`, { pending: html`b` })',
    'pending',
    /'pending' does not exist in type 'AsyncStates'/,
  ],
  'an else-branch for an async computed': [
    'when(user, html`a`, html`b`)',
    'html`b`',
    /no properties in common with type 'AsyncStates'/,
  ],
  'options with a condition': [
    'when(open(), html`a`, { loading: html`b` })',
    'loading',
    /'loading' does not exist in type/,
  ],
  'options with the value of an async computed': [
    'when(user(), html`a`, { loading: html`b` })',
    'loading',
    /'loading' does not exist in type/,
  ],
  'an option that is no template': ['when(user, html`a`, { loading: 5 })', 'loading', /'number' is not assignable/],
  'a function as an option': [
    'when(user, html`a`, { failed: () => html`b` })',
    '() => html',
    /is not assignable to type/,
  ],
  'a value that may be null in the function of a loaded one': [
    'when(nullable, (u) => html`${u.name}`)',
    'u.name',
    /possibly 'null'/,
  ],
  'the loaded value called as if it were the computed': ['when(user, (u) => html`${u().name}`)', 'u()', /not callable/],
  'a branch that is no template': ['when(open(), 5)', '5', /'number' is not assignable/],
};

const runtime = (file: string): string => join(import.meta.dir, file).replaceAll('\\', '/');
const cases = [...Object.entries(VALID), ...Object.entries(INVALID).map(([name, [call]]) => [name, call] as const)];
const setup = [
  `import { html, when } from '${runtime('markers.js')}';`,
  `import type { AsyncComputed, Signal } from '${runtime('types.js')}';`,
  'type User = { name: string };',
  'declare const open: Signal<boolean>;',
  'declare const n: Signal<number | undefined>;',
  'declare const found: Signal<string> | undefined;',
  'declare const user: AsyncComputed<User>;',
  'declare const nullable: AsyncComputed<User | null>;',
  'declare const optional: AsyncComputed<User | undefined>;',
  'declare const missing: AsyncComputed<User> | undefined;',
  'declare const take: (value: User) => string;',
];

const errorsOf = typeCases(
  setup,
  cases.map(([name, call]) => [name, `return ${call};`]),
);

describe('the when() marker', () => {
  test('every form the compiler takes type-checks', () => {
    expect(errorsOf('setup')).toEqual([]);
    for (const name of Object.keys(VALID)) expect({ [name]: errorsOf(name) }).toEqual({ [name]: [] });
  }, 60_000);

  for (const [name, [, at, says]] of Object.entries(INVALID)) {
    test(`${name} is one type error, at the argument that is wrong`, () => {
      const found = errorsOf(name);
      expect(found).toHaveLength(1);
      expect(found[0]!.says).toMatch(says);
      expect(found[0]!.at.startsWith(at)).toBe(true);
    }, 60_000);
  }
});
