/**
 * THANE419 (no-write-to-computed): a computed, or another read-only signal, called with an argument.
 *
 * The type check finds the call (`TS2554: Expected 0 arguments, but got 1`), and the build reports it as its
 * own in that diagnostic's place (computed-writes.ts). These tests run the type check's plugin on a project
 * as esbuild would, and read what it prints and what it gives esbuild. A whole build that fails on it is in
 * src/compiler/findings.test.ts.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { OnStartResult, PluginBuild } from 'esbuild';
import type { LintSeverities } from '../../errors.js';
import {
  TEST_TSCONFIG,
  createTempProject,
  createTestBuildConfig,
  removeTempProject,
  type TempProject,
} from '../../testing/build-project.js';
import { runCheck } from '../../cli/check.js';
import { createTypeSource } from '../../utils/callee-kinds.js';
import { TSCTypeCheckerPlugin } from './tsc-type-checker.js';

const STORE = `import { signal, computed, type ReadonlySignal } from 'thane';

export const price = signal(10);
export const quantity = signal(2);
export const doubled = computed(() => price() * 2);
export const total = computed(() => price() * quantity() + price());
export const more = computed(() => doubled() + 1);
const held = signal(0);
export const exposed: ReadonlySignal<number> = held;
export const cart = { total: computed(() => quantity()), count: signal(0), doubled };
export const format = (amount: number): string => '$' + amount;
`;

// A module with no component and no computed of its own
const PLAIN = `import { doubled } from './store.js';

export const reset = (): void => {
  // @ts-expect-error a line the project marks is the project's
  doubled(1);
  doubled(0);
};
`;

const MAIN = `import { defineComponent, html, signal, computed, type ReadonlySignal } from 'thane';
import { price, doubled, total, more, exposed, cart, format } from './store.js';
import './plain.js';

export const App = defineComponent<{ sum: ReadonlySignal<number> }>(({ props }) => {
  const n = signal(1);
  const dbl = computed(() => n() * 2);
  dbl(5);
  doubled(1);
  total(2);
  more(3);
  cart.total(4);
  cart.doubled(5);
  exposed(6);
  props.sum(7);
  const pick = () => dbl(n() + 1);
  return html\`<button @click=\${() => dbl(8)} title=\${format(price())}>\${dbl()} \${pick()}</button>\`;
});
`;

// What stays the type check's: arguments a function or a signal refuses
const OTHER = `import { signal } from 'thane';
import { format } from './store.js';

const count = signal(0);
export const wrong = [format(1, 2), count(1, 2)];
`;

const plain = (value: unknown): string => String(value).replace(/\x1b\[[0-9;]*m/g, '');

/** Runs `fn` with the console captured: what it printed, as lines without colours */
const printedBy = async (fn: () => Promise<unknown>): Promise<string[]> => {
  const printed: string[] = [];
  const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  console.log =
    console.info =
    console.warn =
    console.error =
      (...args: unknown[]) => void printed.push(...args.map(plain).join(' ').split('\n'));
  try {
    await fn();
  } finally {
    Object.assign(console, saved);
  }
  return printed;
};

/** The type check as a build runs it: what it prints, and what it gives esbuild */
const check = async (
  root: string,
  options: { strict?: boolean; severities?: LintSeverities } = {},
): Promise<{ printed: string[]; errors: string[]; outcome: string }> => {
  let onStart: (() => Promise<OnStartResult | undefined>) | undefined;
  const types = createTypeSource();
  TSCTypeCheckerPlugin({
    strict: options.strict ?? false,
    projectRoot: root,
    types,
    severities: options.severities,
  }).setup({ onStart: (callback: typeof onStart) => (onStart = callback) } as unknown as PluginBuild);
  let result: OnStartResult | undefined;
  let outcome = 'resolved';
  const printed = await printedBy(async () => {
    try {
      result = await onStart?.();
    } catch (error) {
      outcome = `rejected: ${(error as Error).message}`;
    }
  });
  types.use(null);
  const errors = (result?.errors ?? []).map(
    (error) => `${error.location?.line}:${error.location?.column} ${error.text} ${error.notes?.[0]?.text}`,
  );
  return { printed, errors, outcome };
};

/** The diagnostics among printed lines, each as `file:line:column - severity CODE: message | fix` */
const reported = (printed: string[], root: string): string[] =>
  printed.flatMap((line, index) =>
    / - (error|warning) THANE\d+: /.test(line)
      ? [`${line.slice(line.indexOf('src/'))} | ${printed[index + 1]?.trim()}`.replaceAll(root, '')]
      : [],
  );

let project: TempProject;
let other: TempProject;

beforeAll(async () => {
  project = await createTempProject(MAIN, {
    'tsconfig.json': TEST_TSCONFIG,
    'src/store.ts': STORE,
    'src/plain.ts': PLAIN,
  });
  other = await createTempProject(OTHER, { 'tsconfig.json': TEST_TSCONFIG, 'src/store.ts': STORE });
}, 60000);

afterAll(async () => {
  await removeTempProject(project);
  await removeTempProject(other);
});

const COMPUTED = (name: string): string => `error THANE419: \`${name}\` is a computed and cannot be written.`;
const READ_ONLY = (name: string): string => `error THANE419: \`${name}\` is a read-only signal and cannot be written.`;
const BEHIND =
  'fix: Write the signal behind it where that one is declared, or call what its owner exports to change it.';

describe('THANE419: a read-only signal called with an argument', () => {
  test('each call is reported once, where it is, with the signals the computed reads', async () => {
    const { printed, outcome } = await check(project.root);
    expect(outcome).toBe('resolved');
    expect(reported(printed, project.root)).toEqual([
      // A computed of the file
      `src/main.ts:8:3 - ${COMPUTED('dbl')} | fix: Write the signal it reads (\`n\`) instead.`,
      // Computeds of a store: over one signal, over two, and over a computed alone
      `src/main.ts:9:3 - ${COMPUTED('doubled')} | fix: Write the signal it reads (\`price\`) instead.`,
      `src/main.ts:10:3 - ${COMPUTED('total')} | fix: Write one of the signals it reads (\`price\`, \`quantity\`) instead.`,
      `src/main.ts:11:3 - ${COMPUTED('more')} | fix: Write a signal it is worked out from instead.`,
      // Members of an object: declared there, and put there by its name
      `src/main.ts:12:3 - ${COMPUTED('cart.total')} | fix: Write the signal it reads (\`quantity\`) instead.`,
      `src/main.ts:13:3 - ${COMPUTED('cart.doubled')} | fix: Write the signal it reads (\`price\`) instead.`,
      // Read-only signals that are no computed: one a module exposes, and a prop
      `src/main.ts:14:3 - ${READ_ONLY('exposed')} | ${BEHIND}`,
      `src/main.ts:15:3 - ${READ_ONLY('props.sum')} | ${BEHIND}`,
      // In a function of the setup, and in a handler of the template, which the check reads rewritten
      `src/main.ts:16:22 - ${COMPUTED('dbl')} | fix: Write the signal it reads (\`n\`) instead.`,
      `src/main.ts:17:38 - ${COMPUTED('dbl')} | fix: Write the signal it reads (\`n\`) instead.`,
      // A module without a component: the type check reads every file
      `src/plain.ts:6:3 - ${COMPUTED('doubled')} | fix: Write the signal it reads (\`price\`) instead.`,
    ]);
  }, 60000);

  test("the type check's own diagnostic for the call is left out, so nothing else is printed", async () => {
    const { printed } = await check(project.root);
    expect(printed.filter((line) => /TS\d+/.test(line))).toEqual([]);
    expect(printed.some((line) => line.includes('Type check found issues'))).toBe(false);
  }, 60000);

  test('it fails the build, strict or not: esbuild is given each as an error', async () => {
    for (const strict of [false, true]) {
      const { errors, outcome } = await check(project.root, { strict });
      expect(outcome).toBe('resolved');
      expect(errors).toHaveLength(11);
      expect(errors[0]).toBe(
        '8:2 THANE419: `dbl` is a computed and cannot be written. fix: Write the signal it reads (`n`) instead.',
      );
    }
  }, 60000);

  test('`thane check` gives each as a diagnostic, with no type error for the call', async () => {
    let found: Awaited<ReturnType<typeof runCheck>> = [];
    await printedBy(async () => {
      found = await runCheck(createTestBuildConfig(project));
    });
    expect(found.map(({ code, severity }) => `${code} ${severity}`)).toEqual(Array(11).fill('THANE419 error'));
    expect(found.map(({ file, line, column }) => `${file?.split('/').at(-1)}:${line}:${column}`)).toEqual([
      'main.ts:8:3',
      'main.ts:9:3',
      'main.ts:10:3',
      'main.ts:11:3',
      'main.ts:12:3',
      'main.ts:13:3',
      'main.ts:14:3',
      'main.ts:15:3',
      'main.ts:16:22',
      'main.ts:17:38',
      'plain.ts:6:3',
    ]);
  }, 60000);
});

describe('THANE419 and the `lint` setting', () => {
  test("'warning' reports it and lets the build go on", async () => {
    const { printed, errors } = await check(project.root, { severities: { THANE419: 'warning' } });
    expect(errors).toEqual([]);
    const lines = reported(printed, project.root);
    expect(lines).toHaveLength(11);
    expect(lines[0]).toBe(
      'src/main.ts:8:3 - warning THANE419: `dbl` is a computed and cannot be written. | ' +
        'fix: Write the signal it reads (`n`) instead.',
    );
  }, 60000);

  test("'off' leaves the type check's own diagnostics as they are", async () => {
    const { printed, errors } = await check(project.root, { severities: { THANE419: 'off' } });
    expect(errors).toEqual([]);
    expect(reported(printed, project.root)).toEqual([]);
    expect(printed.filter((line) => line.includes('error TS2554: Expected 0 arguments, but got 1.'))).toHaveLength(11);
  }, 60000);
});

describe('what stays a type error', () => {
  test('arguments that a function or a signal refuses', async () => {
    const { printed, errors, outcome } = await check(other.root);
    expect(outcome).toBe('resolved');
    expect(errors).toEqual([]);
    expect(reported(printed, other.root)).toEqual([]);
    expect(printed.filter((line) => line.includes('error TS2554'))).toHaveLength(2);
  }, 60000);
});
