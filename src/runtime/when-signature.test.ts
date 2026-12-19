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
import ts from 'typescript';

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

const USAGE = '/when-signature/usage.ts';
const runtime = (file: string): string => join(import.meta.dir, file).replaceAll('\\', '/');
const cases = [...Object.entries(VALID), ...Object.entries(INVALID).map(([name, [call]]) => [name, call] as const)];
const usage = [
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
  ...cases.map(([, call], i) => `export function case${i}() {\n  return ${call};\n}`),
].join('\n');

/** The diagnostics of the usage file, by case name: what each says, and the text it starts at */
const diagnosticsByCase = (): Map<string, { says: string; at: string }[]> => {
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    types: [],
    skipLibCheck: true,
  };
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile;
  const fileExists = host.fileExists;
  host.getSourceFile = (name, languageVersion, ...rest) =>
    name === USAGE
      ? ts.createSourceFile(name, usage, languageVersion, true)
      : getSourceFile.call(host, name, languageVersion, ...rest);
  host.fileExists = (name) => name === USAGE || fileExists.call(host, name);
  const program = ts.createProgram([join(import.meta.dir, 'markers.ts'), USAGE], options, host);
  const file = program.getSourceFile(USAGE)!;
  const lines = usage.split('\n');
  const byCase = new Map<string, { says: string; at: string }[]>(cases.map(([name]) => [name, []]));
  for (const d of ts.getPreEmitDiagnostics(program, file)) {
    const line = file.getLineAndCharacterOfPosition(d.start ?? 0).line;
    const fn = lines.slice(0, line + 1).findLastIndex((l) => l.startsWith('export function case'));
    const name = fn === -1 ? 'setup' : cases[Number(/case(\d+)/.exec(lines[fn]!)![1])]![0];
    byCase.set(name, [
      ...(byCase.get(name) ?? []),
      { says: ts.flattenDiagnosticMessageText(d.messageText, '\n'), at: usage.slice(d.start ?? 0) },
    ]);
  }
  return byCase;
};

let computed: ReturnType<typeof diagnosticsByCase> | undefined;
const diagnostics = (): ReturnType<typeof diagnosticsByCase> => (computed ??= diagnosticsByCase());

describe('the when() marker', () => {
  test('every form the compiler takes type-checks', () => {
    expect(diagnostics().get('setup')).toBeUndefined();
    for (const name of Object.keys(VALID)) expect({ [name]: diagnostics().get(name) }).toEqual({ [name]: [] });
  }, 60_000);

  for (const [name, [, at, says]] of Object.entries(INVALID)) {
    test(`${name} is one type error, at the argument that is wrong`, () => {
      const found = diagnostics().get(name) ?? [];
      expect(found).toHaveLength(1);
      expect(found[0]!.says).toMatch(says);
      expect(found[0]!.at.startsWith(at)).toBe(true);
    }, 60_000);
  }
});
