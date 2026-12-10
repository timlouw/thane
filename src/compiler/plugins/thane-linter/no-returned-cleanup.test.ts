/**
 * THANE428 (no-returned-cleanup): a function that the function of an `effect()` returns, which nothing calls.
 *
 * The first part runs the rule on syntax alone, which finds a function written where it is returned. The second
 * runs it on a project the build's type check has read, where what is returned is known for a function by its
 * type. What the runtime does with a returned function (nothing) is in src/runtime/ownership.test.ts.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import ts from 'typescript';
import { ErrorCode } from '../../errors.js';
import {
  createTempProject,
  removeTempProject,
  typeCheckProject,
  type TempProject,
} from '../../testing/build-project.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';
import { noReturnedCleanup } from './rules/index.js';

/** What the rule reports for a source: each diagnostic as its two sentences */
const lint = (source: string, path = 'test.ts', types: CalleeKinds = UNTYPED): string[] => {
  const sourceFile = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics = noReturnedCleanup.check(sourceFile, path, types);
  for (const diagnostic of diagnostics) {
    expect(diagnostic.code).toBe(ErrorCode.NO_RETURNED_CLEANUP);
    expect(diagnostic.severity).toBe('error');
  }
  return diagnostics.map((diagnostic) => `${diagnostic.message} ${diagnostic.fix}`);
};

const HEAD = "import { computed, effect, onCleanup, signal } from 'thane';\nconst delay = signal(100);\n";

const RETURNED = "is returned from an effect's function, and nothing calls what an effect returns.";
const REGISTER = (call: string): string => `Register it in the run instead: \`onCleanup(${call})\`.`;
const WHERE_MADE = 'Register the cleanup in the run, where it is made, with `onCleanup(…)`, and return nothing.';

describe('THANE428 on syntax: a function written where the effect returns', () => {
  test('in a return of its function', () => {
    expect(
      lint(`${HEAD}
effect(() => {
  const id = setInterval(() => {}, delay());
  return () => clearInterval(id);
});
`),
    ).toEqual([`\`() => clearInterval(id)\` ${RETURNED} ${REGISTER('() => clearInterval(id)')}`]);
  });

  test('as the body of an arrow function, and in a function expression', () => {
    expect(
      lint(`${HEAD}
effect(() => () => console.log(delay()));
effect(function () {
  delay();
  return function stop() {};
});
`),
    ).toEqual([
      `\`() => console.log(delay())\` ${RETURNED} ${REGISTER('() => console.log(delay())')}`,
      `\`function stop() {}\` ${RETURNED} ${REGISTER('function stop() {}')}`,
    ]);
  });

  test('every return of the function, one inside a condition or a loop too', () => {
    expect(
      lint(`${HEAD}
effect(() => {
  if (delay() > 10) return () => console.log('slow');
  for (const n of [1, 2]) {
    if (n === delay()) return () => console.log(n);
  }
  return;
});
`),
    ).toEqual([
      `\`() => console.log('slow')\` ${RETURNED} ${REGISTER("() => console.log('slow')")}`,
      `\`() => console.log(n)\` ${RETURNED} ${REGISTER('() => console.log(n)')}`,
    ]);
  });

  test('as a branch of a condition: the cleanup is registered where it is made', () => {
    expect(
      lint(`${HEAD}
effect(() => {
  return delay() > 10 ? () => console.log('slow') : undefined;
});
effect(() => delay() > 10 && (() => console.log('slow')));
effect(() => (delay() > 10 ? undefined : null) ?? (() => {}));
`),
    ).toEqual([
      `\`delay() > 10 ? () => console.log('slow'…\` ${RETURNED} ${WHERE_MADE}`,
      `\`delay() > 10 && (() => console.log('slo…\` ${RETURNED} ${WHERE_MADE}`,
      `\`(delay() > 10 ? undefined : null) ?? ((…\` ${RETURNED} ${WHERE_MADE}`,
    ]);
  });

  test('a long function is cut in both sentences', () => {
    const [reported] = lint(`${HEAD}
effect(() => {
  return () => {
    console.log('a cleanup that takes more than one line to write, and more than the sentence has room for');
  };
});
`);
    expect(reported).toBe(
      `\`() => { console.log('a cleanup that tak…\` ${RETURNED} ` +
        "Register it in the run instead: `onCleanup(() => { console.log('a cleanup that takes more than one line to write, …)`.",
    );
  });

  test('not reported: onCleanup(), a return of nothing or of a value, and a function of a function inside', () => {
    expect(
      lint(`${HEAD}
effect(() => {
  const id = setInterval(() => {}, delay());
  onCleanup(() => clearInterval(id));
});
effect(() => onCleanup(() => console.log(delay())));
effect(() => {
  if (delay() === 0) return;
  const later = () => {
    return () => delay();
  };
  class Timer {
    stop() {
      return () => delay();
    }
  }
  console.log(later, Timer);
  return undefined;
});
effect(() => console.log(delay()));
effect(() => [1, 2].map((n) => () => n + delay()));
`),
    ).toEqual([]);
  });

  test('not reported: a computed that gives a function, and an effect without a function', () => {
    expect(
      lint(`${HEAD}
const stopper = computed(() => () => delay());
effect();
console.log(stopper);
`),
    ).toEqual([]);
  });

  test('without types, a function that is not written in the return is not known for one', () => {
    expect(
      lint(`${HEAD}
const start = () => () => {};
effect(start);
effect(() => delay.subscribe(() => {}));
effect(() => {
  const stop = () => {};
  return stop;
});
`),
    ).toEqual([]);
  });
});

const TYPED_HEAD = "import { effect, onCleanup, signal, type Signal } from 'thane';\n";

const FILES: Record<string, string> = {
  // What is returned is a function by its type
  'src/typed.ts': `${TYPED_HEAD}
const delay = signal(100);
const update = (): void => {};
const start = (): (() => void) => () => {};
const maybe = (): void | (() => void) => undefined;
const timers = { stop: (): void => {} };

effect(() => delay.subscribe(update, true));
effect(() => {
  delay();
  return timers.stop;
});
effect(() => {
  const stop = start();
  if (delay() > 10) return stop;
  return maybe();
});
effect(() => (delay() > 10 ? start() : undefined));
`,
  // A function given by name
  'src/named.ts': `${TYPED_HEAD}
const delay = signal(100);
const start = (): (() => void) => () => {};
const sometimes = (): (() => void) | undefined => (delay() > 10 ? start() : undefined);
const tick = (): void => void delay();
const count = (): number => delay();
const timers = { start };

effect(start);
effect(sometimes);
effect(timers.start);
effect(tick);
effect(count);
`,
  // What gives no function, and what is written for a write
  'src/plain.ts': `${TYPED_HEAD}
const delay = signal(100);
const handler: Signal<() => void> = signal(() => {});
const pick = (): (() => void) => () => {};
const loose: any = () => () => {};
let current: () => void = () => {};

effect(() => delay(delay() + 1));
effect(() => handler(pick()));
effect(() => (current = pick()));
effect(() => console.log(delay(), current));
effect(() => [1, 2].map((n) => () => n + delay()));
effect(() => loose());
effect(() => {
  onCleanup(pick());
  return delay();
});
`,
};

let project: TempProject;
let types: CalleeKinds;
let endBuild: () => void;

const lintFile = (file: string): string[] => lint(FILES[`src/${file}`]!, join(project.srcDir, file), types);

beforeAll(async () => {
  project = await createTempProject("import './typed.js';\nimport './named.js';\nimport './plain.js';\n", FILES);
  const checked = await typeCheckProject(project);
  types = checked.types;
  endBuild = checked.end;
  // The fixtures have no type error: the check prints only the line that says it runs
  expect(checked.printed.slice(1)).toEqual([]);
}, 60000);

afterAll(async () => {
  endBuild?.();
  await removeTempProject(project);
});

describe('THANE428 with the type check', () => {
  const OR_BRACES = (call: string): string =>
    `Register it in the run instead, \`onCleanup(${call})\`, or give the function a body in braces if it is no cleanup.`;

  test('a call, a name or a member that is a function by its type, alone or in a union', () => {
    expect(lintFile('typed.ts')).toEqual([
      `\`delay.subscribe(update, true)\` ${RETURNED} ${OR_BRACES('delay.subscribe(update, true)')}`,
      `\`timers.stop\` ${RETURNED} ${REGISTER('timers.stop')}`,
      `\`stop\` ${RETURNED} ${REGISTER('stop')}`,
      `\`maybe()\` ${RETURNED} ${REGISTER('maybe()')}`,
      `\`(delay() > 10 ? start() : undefined)\` ${RETURNED} ${WHERE_MADE}`,
    ]);
  });

  test('a function given by name that returns a function; one that returns nothing or a value is not reported', () => {
    const BY_NAME = (name: string): string =>
      `\`${name}\` returns a function, and nothing calls what the function of an effect returns. ` +
      `Call it in the effect and register what it returns: \`effect(() => onCleanup(${name}()))\`.`;
    expect(lintFile('named.ts')).toEqual([BY_NAME('start'), BY_NAME('sometimes'), BY_NAME('timers.start')]);
  });

  test('not reported: a value, a write of a signal or of a variable, an array of functions, and `any`', () => {
    expect(lintFile('plain.ts')).toEqual([]);
  });
});
