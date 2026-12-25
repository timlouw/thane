/**
 * The rules about async computeds and actions: THANE420 (unhandled-async-failure), THANE421
 * (unhandled-action-failure), THANE422 (stale-write-after-await), THANE423 (async-write-outside-action), THANE424
 * (fetch-without-signal) and THANE427 (plain-read-in-async-computed).
 *
 * The first part runs each rule on syntax alone, which is what it has for what a file declares. The second runs
 * them on a project the build's type check has read, where a store's signals and async computeds are known, and
 * where a failure that another file shows is seen. Whole builds are the examples of docs/reactivity-rules.md.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { parse } from '../../typescript.js';
import {
  createTempProject,
  removeTempProject,
  typeCheckProject,
  type TempProject,
} from '../../testing/build-project.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';
import { asyncWriteOutsideAction } from './rules/async-write-outside-action.js';
import { fetchWithoutSignal } from './rules/fetch-without-signal.js';
import { plainReadInAsyncComputed } from './rules/plain-read-in-async-computed.js';
import { staleWriteAfterAwait } from './rules/stale-write-after-await.js';
import { unhandledActionFailure } from './rules/unhandled-action-failure.js';
import { unhandledAsyncFailure } from './rules/unhandled-async-failure.js';
import type { LintRule } from './rules/lint-utils.js';
import { isAppSource } from './thane-linter.js';

/** What a rule reports for a source: each diagnostic as its line and its two sentences */
const lint = (rule: LintRule, source: string, path = 'test.ts', types: CalleeKinds = UNTYPED): string[] => {
  const sourceFile = parse(path, source);
  const diagnostics = rule.check(sourceFile, path, types);
  for (const diagnostic of diagnostics) {
    expect(diagnostic.code).toBe(rule.code);
    expect(diagnostic.severity).toBe(rule.severity);
  }
  return diagnostics.map((diagnostic) => `${diagnostic.location?.line}: ${diagnostic.message} ${diagnostic.fix}`);
};

const IMPORTS = "import { action, computed, defineComponent, effect, html, signal, when } from 'thane';\n";

/** A module with one component: `setup` is the lines of its setup, and `template` what it shows */
const component = (
  setup: string,
  template = '<p>ok</p>',
): string => `${IMPORTS}export const App = defineComponent(() => {
${setup}
  return html\`${template}\`;
});
`;

// ─────────────────────────────────────────────────────────────────────────────
// THANE420
// ─────────────────────────────────────────────────────────────────────────────

const USER = '  const user = computed(async (signal) => api.user(signal));';
const UNSHOWN_FAILURE = (name: string): string =>
  `\`${name}\` is shown in a template, and nothing shows that it failed: no \`failed\` template, and no read of \`${name}.error()\`. ` +
  `Give its \`when()\` one, \`when(${name}, ready, { loading, failed })\`, or show \`${name}.error()\`.`;

describe('THANE420: an async computed that is shown, and whose failure is not', () => {
  const check = (setup: string, template: string): string[] => lint(unhandledAsyncFailure, component(setup, template));

  test('its value in a template, with nothing for a failure', () => {
    expect(check(USER, '<p>${user()?.name}</p>')).toEqual([`3: ${UNSHOWN_FAILURE('user')}`]);
  });

  test('a `when()` of it without `failed`, and its `loading()` alone', () => {
    expect(check(USER, '${when(user, html`<p>in</p>`, { loading: html`<p>…</p>` })}')).toEqual([
      `3: ${UNSHOWN_FAILURE('user')}`,
    ]);
    expect(check(USER, '<p class:busy=${user.loading()}>x</p>')).toEqual([`3: ${UNSHOWN_FAILURE('user')}`]);
  });

  test('one of the module, shown by the component', () => {
    const source = `${IMPORTS}const user = computed(async () => api.user());
export const App = defineComponent(() => html\`<p>\${user()?.name}</p>\`);
`;
    expect(lint(unhandledAsyncFailure, source)).toEqual([`2: ${UNSHOWN_FAILURE('user')}`]);
  });

  test('a long name is cut short', () => {
    const name = 'profile'.repeat(8);
    const [reported] = check(USER.replace('user', name), `<p>\${${name}()?.name}</p>`);
    expect(reported).toContain('`profileprofileprofilepr…` is shown in a template');
  });
});

describe('THANE420: an async computed that is read again, with a `failed` template for all its failures', () => {
  const check = (setup: string, template: string): string[] => lint(unhandledAsyncFailure, component(setup, template));
  const SHOWN = '${when(user, html`<p>in</p>`, { failed: html`<p>${user.error()?.message}</p>` })}';
  const SILENT =
    '3: `user` is read again while it is shown, and a read that fails then keeps what loaded on screen: nothing says that it failed. Show `user.error()` outside the `failed` template: `${when(user.error(), (error) => html`<p>${error.message}</p>`)}`.';

  test('a `reload()` outside the `failed` template, in a handler or in the setup', () => {
    expect(check(USER, `${SHOWN}<button @click=\${user.reload()}>Refresh</button>`)).toEqual([SILENT]);
    expect(check(`${USER}\n  const refresh = () => user.reload();`, SHOWN)).toEqual([SILENT]);
  });

  test('an action that puts an optimistic value over it, which reloads it', () => {
    const setup = `${USER}\n  const rename = action(async (name: string) => {\n    user.optimistic({ name });\n    await api.rename(name);\n  });`;
    expect(check(setup, SHOWN)).toEqual([SILENT]);
  });

  test('with its `error()` shown outside the `failed` template, it builds', () => {
    expect(
      check(
        USER,
        `${SHOWN}<button @click=\${user.reload()}>Refresh</button>\${when(user.error(), (error) => html\`<p>\${error.message}</p>\`)}`,
      ),
    ).toEqual([]);
    expect(
      check(
        `${USER}\n  const note = computed(() => user.error()?.message ?? '');`,
        `${SHOWN}<p @click=\${user.reload()}>\${note()}</p>`,
      ),
    ).toEqual([]);
  });

  test('a retry in the `failed` template is no second read, and neither is a signal it follows', () => {
    expect(
      check(
        USER,
        '${when(user, html`<p>in</p>`, { failed: html`<p>${user.error()?.message} <button @click=${user.reload()}>Retry</button></p>` })}',
      ),
    ).toEqual([]);
    expect(
      check(
        '  const id = signal(1);\n  const user = computed(async () => api.user(id()));',
        `${SHOWN}<button @click=\${id(id() + 1)}>Next</button>`,
      ),
    ).toEqual([]);
  });

  test('loading on every run: a `when()` in a branch of a condition on its `loading()` shows every failure', () => {
    expect(
      check(
        USER,
        '${when(user.loading(), html`<p>…</p>`, when(user, html`<p>in</p>`, { failed: html`<p>no</p>` }))}<button @click=${user.reload()}>Again</button>',
      ),
    ).toEqual([]);
    // A condition on something else is no such branch
    expect(
      check(
        USER,
        '${when(props.open, when(user, html`<p>in</p>`, { failed: html`<p>no</p>` }))}<button @click=${user.reload()}>Again</button>',
      ),
    ).toEqual([SILENT]);
  });

  test('one that throws the failure of its first load, and gives a later one in its value', () => {
    const later = (given: string): string[] =>
      check(
        `  let last;\n  const user = computed(async () => {\n    try {\n      return (last = { user: await api.user() });\n    } catch (error) {\n      if (!last) throw error;\n      ${given}\n    }\n  });`,
        '${when(user, html`<p>in</p>`, { failed: html`<p>no</p>` })}<button @click=${user.reload()}>Again</button>',
      );
    expect(later('return { ...last, problem: String(error) };')).toEqual([]);
    // What loaded before, and nothing of the failure
    expect(later('return last;')).toHaveLength(1);
    expect(later('return { ...last, error: true };')).toHaveLength(1);
  });

  test('the `failed` template of another computed’s `when()` is outside its own', () => {
    const setup = `${USER}\n  const team = computed(async () => api.team());`;
    expect(
      check(
        setup,
        `${SHOWN}<button @click=\${user.reload()}>Refresh</button>\${when(team, html\`<p>in</p>\`, { failed: html\`<p>\${team.error()?.message ?? user.error()?.message}</p>\` })}`,
      ),
    ).toEqual([]);
  });
});

describe('THANE420: a failure that has somewhere to go', () => {
  const check = (setup: string, template: string): string[] => lint(unhandledAsyncFailure, component(setup, template));

  test('a `failed` template, in any of its `when()`s', () => {
    expect(check(USER, '${when(user, html`<p>in</p>`, { failed: html`<p>no</p>` })}<b>${user()?.name}</b>')).toEqual(
      [],
    );
  });

  test('a read of its `error()`: in the template, and in an effect', () => {
    expect(check(USER, '<p>${user()?.name}</p>${when(user.error(), html`<p>no</p>`)}')).toEqual([]);
    expect(check(`${USER}\n  effect(() => console.error(user.error()));`, '<p>${user()?.name}</p>')).toEqual([]);
  });

  test('another async computed waits for it with `load()`, which rejects with the failure', () => {
    const setup = `${USER}\n  const team = computed(async () => api.team((await user.load()).teamId));`;
    expect(check(setup, '<p>${user()?.name}</p>${when(team, html`<p>in</p>`, { failed: html`<p>no</p>` })}')).toEqual(
      [],
    );
  });

  test('one that no template shows: the runtime reports its failure as an error nothing caught', () => {
    expect(check(`${USER}\n  effect(() => console.log(user()));`, '<p>ok</p>')).toEqual([]);
  });

  test('one that is handed on may be shown with its failure where it arrives', () => {
    expect(check(USER, '<p>${user()?.name}</p>${Profile({ user })}')).toEqual([]);
    expect(check(`${USER}\n  const store = { user };`, '<p>${user()?.name}</p>')).toEqual([]);
  });

  test('without a type check, one the file exports: another file may show its failure', () => {
    const source = `${IMPORTS}export const user = computed(async () => api.user());
export const App = defineComponent(() => html\`<p>\${user()?.name}</p>\`);
`;
    expect(lint(unhandledAsyncFailure, source)).toEqual([]);
    expect(
      lint(unhandledAsyncFailure, source.replace('export const user', 'const user') + 'export { user };\n'),
    ).toEqual([]);
  });

  const giving = (body: string): string[] =>
    check(`  const user = computed(async (signal) => {\n${body}\n  });`, '<p>${user()?.name}</p>');

  test('one that catches its own failure and gives it as a part of its value', () => {
    expect(
      giving(
        '    const id = props.id();\n    try {\n      return { id, user: await api.user(id, signal) };\n    } catch (error) {\n      return { id, problem: String(error) };\n    }',
      ),
    ).toEqual([]);
    // Nothing to load is no failure, and what the `catch` keeps may be given after it
    expect(
      giving(
        "    if (props.id() === undefined) return undefined;\n    let problem = '';\n    try {\n      return { user: await api.user(props.id(), signal) };\n    } catch (error) {\n      problem = String(error);\n    }\n    return { problem };",
      ),
    ).toEqual([]);
    expect(
      giving("    try {\n      return await api.user(signal);\n    } catch {\n      return 'not loaded';\n    }"),
    ).toEqual([]);
  });

  test('and not one whose `catch` gives nothing, or lets a failure through', () => {
    const caught = (given: string): string[] =>
      giving(`    try {\n      return await api.user(signal);\n    } catch (error) {\n      ${given}\n    }`);
    for (const given of [
      'return undefined;',
      'return;',
      'return null;',
      "return '';",
      'return [];',
      'if (left) return [];',
      'throw error;',
      'return { again: await api.user(signal) };',
      'return api.user(signal);',
    ]) {
      expect(caught(given)).toEqual([`3: ${UNSHOWN_FAILURE('user')}`]);
    }
    expect(
      giving(
        '    try {\n      return await api.user(signal);\n    } catch (error) {\n      console.error(error);\n    }\n    return { none: true };',
      ),
    ).toHaveLength(1);
    expect(
      giving(
        '    const found = await api.find(signal);\n    try {\n      return { user: await api.user(found) };\n    } catch {\n      return { failed: true };\n    }',
      ),
    ).toHaveLength(1);
  });

  test('a computed that is not async, and a member of another object with its name', () => {
    expect(check('  const user = computed(() => 1);', '<p>${user()}</p>')).toEqual([]);
    expect(check(USER, '<p>${props.user()}</p>')).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// THANE421
// ─────────────────────────────────────────────────────────────────────────────

const SAVE = '  const save = action(async () => api.save());';
const UNREAD_FAILURE = (name: string): string =>
  `\`${name}\` is an action whose \`error()\` nothing reads, so a call of it that fails shows nothing. ` +
  `Show it where the action is called: \`\${when(${name}.error(), html\`<p>Not saved</p>\`)}\`.`;

describe('THANE421: an action whose failure nothing reads', () => {
  const check = (setup: string, template: string): string[] => lint(unhandledActionFailure, component(setup, template));

  test('called from a template, with its `pending()` shown and its `error()` not', () => {
    expect(check(SAVE, '<button @click=${save()} disabled=${save.pending()}>Save</button>')).toEqual([
      `3: ${UNREAD_FAILURE('save')}`,
    ]);
  });

  test('one of the module, and one that nothing calls', () => {
    const source = `${IMPORTS}const save = action(async () => api.save());\nconst other = action(async () => {});\n`;
    expect(lint(unhandledActionFailure, source)).toEqual([
      `2: ${UNREAD_FAILURE('save')}`,
      `3: ${UNREAD_FAILURE('other')}`,
    ]);
  });

  test('an excerpt without imports: `action()` is known by its name', () => {
    expect(lint(unhandledActionFailure, 'const save = action(async () => api.save());\nsave();')).toEqual([
      `1: ${UNREAD_FAILURE('save')}`,
    ]);
  });
});

describe('THANE421: a failure that is read', () => {
  const check = (setup: string, template: string): string[] => lint(unhandledActionFailure, component(setup, template));

  test('its `error()` in the template, or in an effect', () => {
    expect(check(SAVE, '<button @click=${save()}>Save</button>${when(save.error(), html`<p>no</p>`)}')).toEqual([]);
    expect(check(`${SAVE}\n  effect(() => console.error(save.error()));`, '<p>ok</p>')).toEqual([]);
  });

  test('one that is handed on may have it read where it arrives', () => {
    expect(check(SAVE, '${Form({ save })}')).toEqual([]);
    expect(check(`${SAVE}\n  register(save);`, '<p>ok</p>')).toEqual([]);
  });

  test('without a type check, one the file exports', () => {
    expect(lint(unhandledActionFailure, `${IMPORTS}export const save = action(async () => api.save());\n`)).toEqual([]);
  });

  test('an action that catches every failure itself, so that nothing reaches its `error()`', () => {
    const left = (body: string): string[] =>
      check(`  const failed = signal('');\n  const save = action(async () => {\n${body}\n  });`, '<p>${failed()}</p>');
    expect(
      left('    try {\n      await api.save();\n    } catch (error) {\n      failed(String(error));\n    }'),
    ).toEqual([]);
    expect(
      left(
        '    failed("");\n    try {\n      try {\n        await api.one();\n      } finally {\n        failed("one");\n      }\n' +
          '      return await api.two();\n    } catch {\n      failed("no");\n    } finally {\n      failed("done");\n    }',
      ),
    ).toEqual([]);
    expect(
      check(
        "  const failed = signal('');\n  const save = action(async function () {\n    try {\n      for await (const part of api.parts()) failed(part);\n    } catch {\n      failed('no');\n    }\n  });",
        '<p>${failed()}</p>',
      ),
    ).toEqual([]);
  });

  test('an action whose `catch` tells what it caught and throws it on, so that its optimistic choice is given up', () => {
    const caught = (body: string, name = ' (error)'): string[] =>
      check(
        `  const failed = signal('');\n  const save = action(async () => {\n    rows.optimistic((all) => all, { key: 1 });\n    try {\n      await api.save();\n    } catch${name} {\n${body}\n    }\n  });`,
        '<p>${failed()}</p>',
      );
    expect(caught('      failed(String(error));\n      throw error;')).toEqual([]);
    expect(caught('      const { message } = error as Error;\n      failed(message);\n      throw error;')).toEqual([]);
    // Still reported: it takes something back and says nothing of the failure, only logs it, or tells on one path
    const unread = [`4: ${UNREAD_FAILURE('save')}`];
    expect(caught('      rows(before);\n      throw error;')).toEqual(unread);
    expect(caught('      console.error(error);\n      throw error;')).toEqual(unread);
    expect(caught('      throw new Error(String(error));')).toEqual(unread);
    expect(caught('      if (left) throw error;\n      failed(String(error));')).toEqual(unread);
    expect(caught("      throw new Error('no');", '')).toEqual(unread);
  });

  test('a function that throws on what it told rejects still, so an action that waits for it is asked about', () => {
    expect(
      check(
        "  const failed = signal('');\n  const send = async () => {\n    try {\n      await api.save();\n    } catch (error) {\n      failed(String(error));\n      throw error;\n    }\n  };\n  const save = action(async () => {\n    await send();\n  });",
        '<p>${failed()}</p>',
      ),
    ).toEqual([`12: ${UNREAD_FAILURE('save')}`]);
  });

  test('an action that waits for another action of the file, whose call never rejects', () => {
    const both = (
      body: string,
      reload = 'action(async () => {\n    try {\n      await api.load();\n    } catch {\n      failed("no");\n    }\n  })',
    ): string[] =>
      check(
        `  const failed = signal('');\n  const reload = ${reload};\n  const save = action(async () => {\n${body}\n  });`,
        '<p>${failed()}</p>',
      );
    // After its own try, in its catch, and returned
    expect(
      both(
        '    try {\n      await api.save();\n    } catch {\n      failed("no");\n      return;\n    }\n    await reload();',
      ),
    ).toEqual([]);
    expect(both('    try {\n      await api.save();\n    } catch {\n      await reload();\n    }')).toEqual([]);
    expect(
      both('    try {\n      await api.save();\n    } catch {\n      failed("no");\n    }\n    return reload();'),
    ).toEqual([]);
    // Only the action it waits for is asked about its own failure
    expect(both('    await reload();', 'action(async () => api.load())')).toEqual([`4: ${UNREAD_FAILURE('reload')}`]);
    // A function that is no action may reject, and so may a parameter that has an action's name
    expect(
      both(
        '    try {\n      await api.save();\n    } catch {\n      failed("no");\n    }\n    await reload();',
        'async () => api.load()',
      ),
    ).toEqual([`5: ${UNREAD_FAILURE('save')}`]);
    expect(
      check(
        "  const failed = signal('');\n  const reload = action(async () => {\n    try {\n      await api.load();\n    } catch {\n      failed('no');\n    }\n  });\n  const save = action(async (reload: () => Promise<void>) => {\n    await reload();\n  });",
        '<p>${failed()}</p>',
      ),
    ).toEqual([`11: ${UNREAD_FAILURE('save')}`]);
  });

  test('an action that waits for a function of the file that catches its own failures', () => {
    const CAUGHT =
      "{\n    try {\n      await api.load();\n    } catch {\n      return 'no';\n    }\n    return '';\n  }";
    const waiting = (declared: string, given = 'async () => {\n    failed(await readAgain());\n  }'): string[] =>
      check(`  const failed = signal('');\n${declared}\n  const save = action(${given});`, '<p>${failed()}</p>');
    expect(waiting(`  const readAgain = async () => ${CAUGHT};`)).toEqual([]);
    expect(waiting(`  async function readAgain() ${CAUGHT}`)).toEqual([]);
    // One that waits for another of the kind
    expect(
      waiting(
        `  const read = async () => ${CAUGHT};\n  const readAgain = async () => {\n    return await read();\n  };`,
      ),
    ).toEqual([]);
    // Another function of that name, in a scope the action does not read it from
    expect(
      waiting(
        `  const readAgain = async () => ${CAUGHT};\n  const other = () => {\n    const readAgain = async () => api.load();\n    return readAgain;\n  };`,
      ),
    ).toEqual([]);
    // Still reported: a function that may reject, one that another may take the place of, and a parameter of that name
    expect(waiting('  const readAgain = async () => {\n    return await api.load();\n  };')).toHaveLength(1);
    expect(waiting(`  let readAgain = async () => ${CAUGHT};`)).toHaveLength(1);
    expect(
      waiting(
        `  const readAgain = async () => ${CAUGHT};`,
        'async (readAgain: () => Promise<string>) => {\n    failed(await readAgain());\n  }',
      ),
    ).toHaveLength(1);
  });

  test('an action that returns whether it worked, outside its `try`', () => {
    const given = (after: string): string[] =>
      check(
        `  const failed = signal('');\n  const save = action(async () => {\n    try {\n      await api.save();\n    } catch {\n      failed('no');\n      return false;\n    }\n    return ${after};\n  });`,
        '<p>${failed()}</p>',
      );
    for (const plain of ['true', 'null', 'undefined', '1', "'saved'", '`saved ${failed()}`'])
      expect(given(plain)).toEqual([]);
    // What a call or a variable holds may be a promise
    for (const open of ['api.load()', 'later']) expect(given(open)).toHaveLength(1);
  });

  test('near misses, still reported: a failure that can still reach `error()`', () => {
    const reported = (body: string, form = 'async () => {\n__\n  }'): string[] =>
      check(`  const failed = signal('');\n  const save = action(${form.replace('__', body)});`, '<p>${failed()}</p>');
    const ONE = [`4: ${UNREAD_FAILURE('save')}`];
    // A catch that rethrows, a finally that throws, and a try with no catch
    expect(
      reported(
        '    try {\n      await api.save();\n    } catch (error) {\n      failed("no");\n      throw error;\n    }',
      ),
    ).toEqual(ONE);
    expect(
      reported(
        '    try {\n      await api.save();\n    } catch {\n      failed("no");\n    } finally {\n      throw new Error("x");\n    }',
      ),
    ).toEqual(ONE);
    expect(reported('    try {\n      await api.save();\n    } finally {\n      failed("done");\n    }')).toEqual(ONE);
    // An await before the try, and one in the catch
    expect(
      reported('    await api.start();\n    try {\n      await api.save();\n    } catch {\n      failed("no");\n    }'),
    ).toEqual(ONE);
    expect(reported('    try {\n      await api.save();\n    } catch {\n      await api.log();\n    }')).toEqual(ONE);
    // A promise returned from the try, which rejects after the function has returned
    expect(
      reported(
        '    try {\n      await api.start();\n      return api.save();\n    } catch {\n      failed("no");\n    }',
      ),
    ).toEqual(ONE);
    // No await at all, a body that is an expression, and a function given by its name
    expect(reported('    try {\n      failed("");\n    } catch {\n      failed("no");\n    }')).toEqual(ONE);
    expect(reported('', 'async () => api.save()')).toEqual(ONE);
    expect(reported('', 'saveIt')).toEqual(ONE);
  });

  test('an `action` that is not thane’s: one the file declares, and one it imports from elsewhere', () => {
    expect(
      lint(unhandledActionFailure, "const action = (name: string) => ({ name });\nconst add = action('add');\n"),
    ).toEqual([]);
    expect(
      lint(unhandledActionFailure, "import { action } from './redux.js';\nconst add = action(async () => {});\n"),
    ).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// THANE422
// ─────────────────────────────────────────────────────────────────────────────

const COUNT = '  const count = signal(0);\n  const items = signal<number[]>([]);';
/** The message, and the fix: the write as it reads the signal again, or else where the read goes */
const STALE = (write: string, signal: string, name: string, again?: string): string =>
  `\`${write}\` writes \`${signal}\` from \`${name}\`, which was read before the \`await\`: a change made while it waited is lost. ` +
  (again
    ? `Read the signal again after the \`await\`, in the write: \`${again}\`.`
    : `Read \`${signal}()\` again after the \`await\`, in the place of \`${name}\`.`);

describe('THANE422: a write after an await, worked out from a value read before it', () => {
  const check = (setup: string): string[] => lint(staleWriteAfterAwait, component(`${COUNT}\n${setup}`));

  test('in an action, the value of before the save', () => {
    expect(
      check(
        '  const add = action(async () => {\n    const n = count();\n    await api.save(n);\n    count(n + 1);\n  });',
      ),
    ).toEqual([`8: ${STALE('count(n + 1)', 'count', 'n', 'count(count() + 1)')}`]);
  });

  test('in any async function, with the await in the write itself, and a destructured read', () => {
    expect(
      check('  const add = async () => {\n    const n = count();\n    count(n + (await api.step()));\n  };'),
    ).toEqual([`7: ${STALE('count(n + (await api.step()))', 'count', 'n')}`]);
    expect(
      check(
        '  const add = async () => {\n    const [first, ...rest] = items();\n    await api.drop(first);\n    items(rest);\n  };',
      ),
    ).toEqual([`8: ${STALE('items(rest)', 'items', 'rest')}`]);
  });

  test('on each turn of a `for await`, and in a loop whose turn ends with an await', () => {
    expect(
      check(
        '  const fill = action(async () => {\n    const seen = items();\n    for await (const n of api.numbers()) items([...seen, n]);\n  });',
      ),
    ).toEqual([`7: ${STALE('items([...seen, n])', 'items', 'seen', 'items([...items(), n])')}`]);
    expect(
      check(
        '  const fill = action(async (all: number[]) => {\n    const n = count();\n    for (const each of all) {\n      count(n + each);\n      await api.save(each);\n    }\n  });',
      ),
    ).toEqual([`8: ${STALE('count(n + each)', 'count', 'n', 'count(count() + each)')}`]);
  });
});

describe('THANE422: the fix is the write the file makes, reading the signal again', () => {
  const check = (setup: string): string[] => lint(staleWriteAfterAwait, component(`${COUNT}\n${setup}`));

  test('of the signal it writes, by its name, with a field and a value worked out from the read', () => {
    expect(
      check(
        "  const text = signal('');\n  const add = action(async (x: string) => {\n    const before = text();\n    await api.save(x);\n    text(before + x);\n  });",
      ),
    ).toEqual([`9: ${STALE('text(before + x)', 'text', 'before', 'text(text() + x)')}`]);
    expect(
      check(
        "  const detail = signal({ id: 1, title: 'a' });\n  const rename = action(async (title: string) => {\n    const d = detail();\n    await api.save(title);\n    detail({ id: d.id, title, d });\n  });",
      ),
    ).toEqual([
      `9: ${STALE('detail({ id: d.id, title, d })', 'detail', 'd', 'detail({ id: detail().id, title, d: detail() })')}`,
    ]);
    expect(
      check(
        '  const add = action(async () => {\n    const twice = count() * 2;\n    await api.save(twice);\n    count(twice / 2 + 1);\n  });',
      ),
    ).toEqual([`8: ${STALE('count(twice / 2 + 1)', 'count', 'twice', 'count((count() * 2) / 2 + 1)')}`]);
  });
});

describe('THANE422: what is not a stale write', () => {
  const check = (setup: string): string[] => lint(staleWriteAfterAwait, component(`${COUNT}\n${setup}`));

  test('the signal read again where it is written', () => {
    expect(
      check('  const add = action(async () => {\n    await api.save(count());\n    count(count() + 1);\n  });'),
    ).toEqual([]);
  });

  test('a write before the await, and a read after it', () => {
    expect(
      check(
        '  const add = action(async () => {\n    const n = count();\n    count(n + 1);\n    await api.save(n);\n  });',
      ),
    ).toEqual([]);
    expect(
      check(
        '  const add = action(async () => {\n    await api.save();\n    const n = count();\n    count(n + 1);\n  });',
      ),
    ).toEqual([]);
  });

  test('a value read from one signal and written to another: what was sent', () => {
    expect(
      check(
        '  const add = action(async () => {\n    const n = count();\n    await api.save(n);\n    items([n]);\n  });',
      ),
    ).toEqual([]);
  });

  test('a function without an await, a `let`, and a read in a loop that reads again on each turn', () => {
    expect(check('  const add = () => {\n    const n = count();\n    count(n + 1);\n  };')).toEqual([]);
    expect(
      check(
        '  const add = async () => {\n    let n = count();\n    await api.save();\n    n = count();\n    count(n + 1);\n  };',
      ),
    ).toEqual([]);
    expect(
      check(
        '  const fill = action(async (all: number[]) => {\n    for (const each of all) {\n      const n = count();\n      count(n + each);\n      await api.save(each);\n    }\n  });',
      ),
    ).toEqual([]);
  });

  test('an await in a branch that returns', () => {
    expect(
      check(
        '  const add = action(async () => {\n    const n = count();\n    if (n > 9) {\n      await api.full();\n      return;\n    }\n    count(n + 1);\n  });',
      ),
    ).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// THANE423
// ─────────────────────────────────────────────────────────────────────────────

const STATE =
  '  const user = signal<unknown>(null);\n  const loading = signal(false);\n  const failed = signal<unknown>(null);';
const WHY = 'outside an `action()`: nothing knows which call started last, or that one failed.';
const ACTION_FIX =
  "A load is `computed(async (signal) => …)` in its signal's place; a save is `action(async () => …)`, which may write signals after its `await`.";
const NO_LOAD = 'a save is `action(async () => …)`, which may write signals after its `await`.';
/** The fix that quotes the load: with the signal's name where a write of it is given what was loaded */
const LOADS = (from: string, name?: string): string =>
  name
    ? `A load is \`const ${name} = computed(async () => ${from})\`; ${NO_LOAD}`
    : `A load is \`computed(async () => ${from})\` in its signal's place; ${NO_LOAD}`;
const WRITTEN = (write: string, where: string, fix = ACTION_FIX): string =>
  `\`${write}\` writes a signal ${where} ${WHY} ${fix}`;

describe('THANE423: a signal written when a promise has settled, outside an action', () => {
  const check = (setup: string): string[] => lint(asyncWriteOutsideAction, component(`${STATE}\n${setup}`));

  test('in `.then()`, `.catch()` and `.finally()`', () => {
    expect(
      check(
        '  api.user()\n    .then((found) => user(found))\n    .catch((error) => failed(error))\n    .finally(() => loading(false));',
      ),
    ).toEqual([
      `9: ${WRITTEN('loading(false)', 'in `.finally()`')}`,
      `8: ${WRITTEN('failed(error)', 'in `.catch()`')}`,
      `7: ${WRITTEN('user(found)', 'in `.then()`', LOADS('api.user()', 'user'))}`,
    ]);
  });

  test('a signal given as the callback', () => {
    expect(check('  api.user().then(user, failed);')).toEqual([
      `6: \`user\` is given to \`.then()\`, which writes it ${WHY} ${LOADS('api.user()', 'user')}`,
      `6: \`failed\` is given to \`.then()\`, which writes it ${WHY} ${ACTION_FIX}`,
    ]);
  });

  test('the fix quotes the load: what the write is given, from `.then()`, an `await` or a variable one filled', () => {
    // Every write of the function has the fix of its load, the flags too
    expect(
      check(
        '  const load = async (id: number) => {\n    loading(true);\n    try {\n      const found = await api.user(id);\n      user({ ...found, id });\n    } finally {\n      loading(false);\n    }\n  };',
      ),
    ).toEqual([
      `10: ${WRITTEN('user({ ...found, id })', 'after an `await`', LOADS('api.user(id)', 'user'))}`,
      `12: ${WRITTEN('loading(false)', 'after an `await`', LOADS('api.user(id)', 'user'))}`,
    ]);
    // A variable that is assigned, and a write the function leaves to another: no name to give
    expect(
      check(
        '  const keep = (found: unknown) => user(found);\n  const load = async () => {\n    let found: unknown;\n    found = await api.user();\n    keep(found);\n  };',
      ),
    ).toEqual([`10: ${CALLED('keep', 'user', 'after an `await`', LOADS('api.user()'))}`]);
    // A promise too long to quote, and a `fetch()`, which takes the computed's `signal`
    expect(
      check(
        '  api.user(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20).then((found) => user(found));',
      ),
    ).toEqual([`6: ${WRITTEN('user(found)', 'in `.then()`', LOADS('…', 'user'))}`]);
    expect(check("  const load = async () => {\n    user(await fetch('/api/user'));\n  };")).toEqual([
      `7: ${WRITTEN("user(await fetch('/api/user'))", 'after an `await`')}`,
    ]);
    // A function that writes nothing of what it waited for may be a save
    expect(
      check('  const save = async () => {\n    loading(true);\n    await api.save(user());\n    loading(false);\n  };'),
    ).toEqual([`9: ${WRITTEN('loading(false)', 'after an `await`')}`]);
  });

  test('after an `await` of an async function: a handler, a hook, a function of the module', () => {
    expect(
      check('  const load = async () => {\n    loading(true);\n    user(await api.user());\n    loading(false);\n  };'),
    ).toEqual([
      `8: ${WRITTEN('user(await api.user())', 'after an `await`', LOADS('api.user()', 'user'))}`,
      `9: ${WRITTEN('loading(false)', 'after an `await`', LOADS('api.user()', 'user'))}`,
    ]);
    const source = `${IMPORTS}const user = signal<unknown>(null);
export async function load() {
  const found = await api.user();
  user(found);
}
`;
    expect(lint(asyncWriteOutsideAction, source)).toEqual([
      `5: ${WRITTEN('user(found)', 'after an `await`', LOADS('api.user()', 'user'))}`,
    ]);
  });

  test('in a `catch` and a `finally` after the await, and on each turn of a `for await`', () => {
    expect(
      check(
        '  const load = async () => {\n    try {\n      await api.user();\n    } catch (error) {\n      failed(error);\n    } finally {\n      loading(false);\n    }\n  };',
      ),
    ).toEqual([
      `10: ${WRITTEN('failed(error)', 'after an `await`')}`,
      `12: ${WRITTEN('loading(false)', 'after an `await`')}`,
    ]);
    expect(check('  const read = async () => {\n    for await (const part of api.parts()) user(part);\n  };')).toEqual([
      `7: ${WRITTEN('user(part)', 'after an `await`')}`,
    ]);
  });

  test('a write in a `.then()` callback that awaits is reported once', () => {
    expect(check('  api.user().then(async (found) => {\n    await api.log();\n    user(found);\n  });')).toEqual([
      `8: ${WRITTEN('user(found)', 'in `.then()`', LOADS('api.user()', 'user'))}`,
    ]);
  });
});

/** What is reported for a call of `fn`, a function of the file that writes `signal`, in `where` */
function CALLED(fn: string, signal: string, where: string, fix = ACTION_FIX): string {
  return `\`${fn}()\` writes \`${signal}\` ${where} ${WHY} ${fix}`;
}

describe('THANE423: a function of the file that writes, called when a promise has settled', () => {
  const check = (setup: string, before = ''): string[] =>
    lint(asyncWriteOutsideAction, `${before}${component(`${STATE}\n${setup}`)}`);

  test('after an `await`, and in `.then()`: an arrow held by a `const`, and a function declaration', () => {
    expect(
      check(
        '  const finish = () => loading(false);\n  function keep(found: unknown) { user(found); }\n' +
          '  const load = async () => {\n    keep(await api.user());\n    finish();\n  };\n' +
          '  api.user().then((found) => keep(found));',
      ),
    ).toEqual([
      `9: ${CALLED('keep', 'user', 'after an `await`', LOADS('api.user()'))}`,
      `10: ${CALLED('finish', 'loading', 'after an `await`', LOADS('api.user()'))}`,
      `12: ${CALLED('keep', 'user', 'in `.then()`', LOADS('api.user()'))}`,
    ]);
  });

  test('a function of the module, whose write is in a callback it runs', () => {
    const source = `${IMPORTS}const user = signal<unknown[]>([]);
const keep = (rows: unknown[]) => { rows.forEach((row) => user([row])); };
export async function load() {
  keep(await api.rows());
}
`;
    expect(lint(asyncWriteOutsideAction, source)).toEqual([
      `5: ${CALLED('keep', 'user', 'after an `await`', LOADS('api.rows()'))}`,
    ]);
  });

  test('given by its name to `.then()`', () => {
    expect(
      check(
        '  const keep = (found: unknown) => user(found);\n  api.user().then(keep).finally(() => finish());\n  function finish() { loading(false); }',
      ),
    ).toEqual([
      `7: ${CALLED('finish', 'loading', 'in `.finally()`', ACTION_FIX)}`,
      `7: ${CALLED('keep', 'user', 'in `.then()`', LOADS('api.user()'))}`,
    ]);
  });

  test('given to a function of the file that runs it when a promise has settled', () => {
    const from = 'in a callback of `settle()`';
    for (const settle of [
      'const settle = <T>(load: Promise<T>, done: (value: T) => void, not: (error: unknown) => void) => { load.then(done, not); };\n',
      'const settle = <T>(load: Promise<T>, done: (value: T) => void, not: (error: unknown) => void) =>\n  load.then((value) => done(value)).catch((error) => { not(error); });\n',
      'async function settle<T>(load: Promise<T>, done: (value: T) => void, not: (error: unknown) => void) {\n  try { done(await load); } catch (error) { not(error); }\n}\n',
    ]) {
      expect(
        check(
          '  const keep = (found: unknown) => user(found);\n  settle(api.user(), keep, failed);\n  settle(api.user(), (found) => user(found), () => loading(false));',
          settle,
        ).map((line) => line.replace(/^\d+: /, '')),
      ).toEqual([
        CALLED('keep', 'user', from, ACTION_FIX),
        `\`failed\` is given to a callback of \`settle()\`, which writes it ${WHY} ${ACTION_FIX}`,
        WRITTEN('user(found)', from),
        WRITTEN('loading(false)', from),
      ]);
    }
  });

  describe('near misses, which build', () => {
    test('given to a function that runs it now, or that gives something else to the promise', () => {
      expect(
        check(
          '  const keep = (found: unknown) => user(found);\n  now(1, keep);\n  start(keep, () => api.log());',
          'const now = (value: number, done: (value: number) => void) => done(value);\n' +
            'const start = async (first: (value: number) => void, then: () => void) => { first(1); await api.user(); then(); };\n',
        ),
      ).toEqual([]);
    });

    test('in an action, where a helper writes for it', () => {
      expect(
        check(
          '  const save = action(async () => { await settle(api.save(), () => loading(false)); });',
          'const settle = (load: Promise<unknown>, done: () => void) => load.then(done);\n',
        ),
      ).toEqual([]);
    });

    test('before the first `await`, and a function that only reads', () => {
      expect(
        check(
          '  const start = () => loading(true);\n  const busy = () => loading();\n' +
            '  const load = async () => {\n    start();\n    await api.user();\n    busy();\n  };',
        ),
      ).toEqual([]);
    });

    test('in an action, and in a function that the async function makes or hands on', () => {
      expect(
        check(
          '  const finish = () => loading(false);\n' +
            '  const save = action(async () => {\n    await api.save();\n    finish();\n  });\n' +
            '  const listen = async () => {\n    const socket = await api.open();\n    socket.onmessage = () => finish();\n  };',
        ),
      ).toEqual([]);
    });

    test('one call deep, an async function it calls, a write it schedules, and a name that is no function of the file', () => {
      expect(
        check(
          '  const finish = () => loading(false);\n  const done = () => finish();\n' +
            '  const reload = async () => { await api.user(); };\n  const later = () => setTimeout(() => loading(false), 0);\n' +
            '  const load = async (report: () => void) => {\n    await api.user();\n    done();\n    void reload();\n    later();\n    report();\n    imported();\n  };',
          "import { imported } from './imported.js';\n",
        ),
      ).toEqual([]);
    });
  });
});

describe('THANE423: what it leaves alone', () => {
  const check = (setup: string): string[] => lint(asyncWriteOutsideAction, component(`${STATE}\n${setup}`));

  test('the function of an action, and a function written inside it', () => {
    expect(
      check(
        '  const save = action(async () => {\n    loading(true);\n    user(await api.save());\n    api.log().then(() => loading(false));\n    await Promise.all([1, 2].map(async (id) => {\n      await api.one(id);\n      user(id);\n    }));\n  });',
      ),
    ).toEqual([]);
  });

  test('a write before the first await, and an await in a branch that returns', () => {
    expect(check('  const load = async () => {\n    loading(true);\n    await api.user();\n  };')).toEqual([]);
    expect(
      check(
        '  const toggle = async () => {\n    if (loading()) {\n      await api.stop();\n      return;\n    }\n    loading(true);\n  };',
      ),
    ).toEqual([]);
  });

  test('a connection’s handler, and a callback of an async function', () => {
    expect(
      check(
        '  effect(() => {\n    const socket = new WebSocket(url);\n    socket.onmessage = (message) => user(message.data);\n  });',
      ),
    ).toEqual([]);
    expect(
      check(
        '  const listen = async () => {\n    const socket = await api.open();\n    socket.addEventListener("message", (message) => user(message.data));\n  };',
      ),
    ).toEqual([]);
  });

  test('a computed, whose write is THANE418’s', () => {
    expect(
      check(
        '  const found = computed(async () => {\n    const value = await api.user();\n    user(value);\n    return value;\n  });',
      ),
    ).toEqual([]);
  });

  test('a call with an argument of what is not a signal, and a signal that is read', () => {
    expect(
      check(
        '  const load = async () => {\n    await api.user();\n    api.log(1);\n    console.log(user(), loading());\n  };',
      ),
    ).toEqual([]);
    expect(check('  api.user().then((found) => api.log(found)).then(api.done);')).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// THANE424
// ─────────────────────────────────────────────────────────────────────────────

const NO_SIGNAL = (call: string, computed: string): string =>
  `\`${call}\` in ${computed} is not given the run's \`signal\`: an overtaken run's request goes on. ` +
  'Take the signal and pass it on: `computed(async (signal) => … fetch(url, { signal }) …)`.';

describe('THANE424: a fetch in an async computed without the run’s signal', () => {
  test('no options, options without one, and `window.fetch`', () => {
    const source = `const id = signal(1);
const user = computed(async () => (await fetch('/api/user')).json());
const team = computed(async (signal) => {
  const response = await fetch(\`/api/teams/\${id()}\`, { method: 'GET' });
  return (await window.fetch('/api/more', {})).json();
});
`;
    expect(lint(fetchWithoutSignal, source)).toEqual([
      `2: ${NO_SIGNAL("fetch('/api/user')", 'the async computed `user`')}`,
      `4: ${NO_SIGNAL('fetch(`/api/teams/${id()}`, { metho…', 'the async computed `team`')}`,
      `5: ${NO_SIGNAL("window.fetch('/api/more', {})", 'the async computed `team`')}`,
    ]);
  });

  test('in a function written inside it, and in one without a name', () => {
    const source = `const users = computed(async () => Promise.all(ids().map((id) => fetch(\`/api/users/\${id}\`))));
use(computed(async () => fetch('/api/user')));
`;
    expect(lint(fetchWithoutSignal, source)).toEqual([
      `1: ${NO_SIGNAL('fetch(`/api/users/${id}`)', 'the async computed `users`')}`,
      `2: ${NO_SIGNAL("fetch('/api/user')", 'an async computed')}`,
    ]);
  });

  test('in the load of a page', () => {
    const source = `const Page = definePage('/users/:id', async ({ params }) => (await fetch(\`/api/\${params.id}\`)).json(), ({ data }) => html\`\${data.name}\`);
const Aborts = definePage('/a', async (route, signal) => (await fetch('/api/a', { signal })).json(), () => html\`\`);
const Later = definePage('/b', loadB, () => ({ template: html\`\`, onMount: () => void fetch('/seen') }));
`;
    expect(lint(fetchWithoutSignal, source)).toEqual([
      '1: `fetch(`/api/${params.id}`)` in the load of a page is not given its `signal`: the request goes on when the visitor has gone elsewhere. ' +
        'Take the signal and pass it on: `async (route, signal) => … fetch(url, { signal }) …`.',
    ]);
  });

  test('is a warning', () => {
    expect(fetchWithoutSignal.severity).toBe('warning');
  });
});

describe('THANE424: what it leaves alone', () => {
  test('the signal passed: by its name, under another, and in quotes', () => {
    const source = `const a = computed(async (signal) => fetch('/a', { signal }));
const b = computed(async (abort) => fetch('/b', { method: 'GET', signal: abort }));
const c = computed(async (signal) => fetch('/c', { 'signal': signal }));
`;
    expect(lint(fetchWithoutSignal, source)).toEqual([]);
  });

  test('options that come from somewhere else may hold one', () => {
    const source = `const a = computed(async (signal) => fetch('/a', options(signal)));
const b = computed(async (signal) => fetch('/b', { ...defaults, method: 'GET' }));
const c = computed(async (signal) => fetch(request, init));
`;
    expect(lint(fetchWithoutSignal, source)).toEqual([]);
  });

  test('a fetch that is not in an async computed, and a method named fetch', () => {
    const source = `const save = action(async () => fetch('/api/save', { method: 'POST' }));
const plain = computed(() => fetch('/api/user'));
const user = computed(async (signal) => api.fetch('/api/user'));
`;
    expect(lint(fetchWithoutSignal, source)).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// THANE427
// ─────────────────────────────────────────────────────────────────────────────

const NO_WAIT = (read: string, computed: string): string =>
  `\`${read}()\` in ${computed} does not wait for \`${read}\`: it is \`undefined\` until that has loaded. ` +
  `Wait for it: \`await ${read}.load()\`, which gives its value, and fails when \`${read}\` fails.`;

describe('THANE427: a plain read of an async computed in another', () => {
  const USERS = 'const user = computed(async (signal) => api.user(signal));\n';

  test('before and after an await, and in a function written inside', () => {
    const source = `${USERS}const team = computed(async (signal) => {
  const id = user()?.teamId;
  const team = await api.team(id, signal);
  return { team, lead: team.members.find((member) => member.id === user()?.id) };
});
`;
    expect(lint(plainReadInAsyncComputed, source)).toEqual([
      `3: ${NO_WAIT('user', 'the async computed `team`')}`,
      `5: ${NO_WAIT('user', 'the async computed `team`')}`,
    ]);
  });

  test('a long name is cut short', () => {
    const name = 'profile'.repeat(8);
    const source = `const ${name} = computed(async () => api.user());\nconst team = computed(async () => api.team(${name}()));\n`;
    const [reported] = lint(plainReadInAsyncComputed, source);
    expect(reported).toContain('`profileprofileprofi…()` in the async computed `team`');
    expect(reported).toContain('`await profileprofileprofi….load()`');
  });
});

describe('THANE427: what it leaves alone', () => {
  const USERS = 'const user = computed(async (signal) => api.user(signal));\nconst id = signal(1);\n';

  test('`await user.load()`, and its `loading()` and `error()`', () => {
    const source = `${USERS}const team = computed(async (signal) => {
  if (user.loading() || user.error()) return null;
  return api.team((await user.load()).teamId, signal);
});
`;
    expect(lint(plainReadInAsyncComputed, source)).toEqual([]);
  });

  test('a signal and a computed read in an async computed, and an async computed read anywhere else', () => {
    const source = `${USERS}const double = computed(() => id() * 2);
const team = computed(async (signal) => api.team(id(), double(), signal));
const name = computed(() => user()?.name ?? '');
effect(() => console.log(user()));
`;
    expect(lint(plainReadInAsyncComputed, source)).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// With the build's type check
// ─────────────────────────────────────────────────────────────────────────────

const STORE = `import { action, computed, signal } from 'thane';
type User = { name: string; teamId: number };
const later = <T>(value: T): Promise<T> => Promise.resolve(value);

export const id = signal(1);
export const saving = signal(false);
// Shown by a component with a \`failed\` template
export const user = computed(async () => later<User>({ name: 'Ada', teamId: id() }));
// Shown by a component, and its failure by nothing
export const lost = computed(async () => later(id()));
// Shown under another name, with its error read
export const renamed = computed(async () => later(id()));
// Handed on as a prop
export const handed = computed(async () => later(id()));
// Shown by nothing
export const quiet = computed(async () => later(id()));
// An action whose error another file reads, one that nothing reads, and one that is handed on
export const save = action(async () => later(1));
export const drop = action(async () => later(1));
export const send = action(async () => later(1));
`;

const HEAD = `import { computed, defineComponent, html, when, type AsyncComputed } from 'thane';
import { id, saving, user, lost, renamed as other, handed, save, drop, send } from './store.js';
`;

const TYPED: Record<string, string> = {
  'src/store.ts': STORE,
  'src/page.ts': `${HEAD}
const Child = defineComponent<{ shown: AsyncComputed<number>; send: typeof send }>(({ props }) => html\`<i>\${props.shown()}</i>\`);
export const Page = defineComponent(() => html\`
  \${when(user, (u) => html\`<h1>\${u.name}</h1>\`, { loading: html\`<p>…</p>\`, failed: html\`<p>no</p>\` })}
  <p>\${lost()} \${other()} \${String(other.error())}</p>
  \${Child({ shown: handed, send })}
  <button @click=\${save()}>Save</button><button @click=\${drop()}>Drop</button>
  \${when(save.error(), html\`<p>Not saved</p>\`)}
\`);
`,
  // A store's signal written after an await and in \`.then()\`, and a store's async computed read in another
  'src/loads.ts': `${HEAD}
export const load = async (): Promise<void> => {
  saving(true);
  await Promise.resolve();
  saving(false);
};
export const start = (): void => void Promise.resolve(2).then(id);
export const team = computed(async () => ({ of: user()?.teamId, name: (await user.load()).name }));
export const Loads = defineComponent(() => html\`\${when(team, html\`<p>in</p>\`, { failed: html\`<p>no</p>\` })}\`);
`,
};

let project: TempProject;
let types: CalleeKinds;
let endBuild: () => void;

const lintFile = (rule: LintRule, file: string): string[] =>
  lint(rule, TYPED[`src/${file}`]!, join(project.srcDir, file), types);

beforeAll(async () => {
  const { 'src/store.ts': _store, ...sources } = TYPED;
  project = await createTempProject("import './page.js';\nimport './loads.js';\n", {
    'src/store.ts': STORE,
    ...sources,
  });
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

describe('with the type check: a failure that another file shows', () => {
  test('THANE420 reports the store’s async computed that a page shows without its failure, and no other', () => {
    expect(lintFile(unhandledAsyncFailure, 'store.ts')).toEqual([`10: ${UNSHOWN_FAILURE('lost')}`]);
  });

  test('THANE421 reports the store’s action whose `error()` no file reads, and no other', () => {
    expect(lintFile(unhandledActionFailure, 'store.ts')).toEqual([`19: ${UNREAD_FAILURE('drop')}`]);
  });

  test('a page’s own async computed, shown with its `failed` template, is not reported', () => {
    expect(lintFile(unhandledAsyncFailure, 'loads.ts')).toEqual([]);
  });
});

describe('with the type check: what a name of another file is', () => {
  test('THANE423 knows a store’s signal: written after an await, and given to `.then()`', () => {
    expect(lintFile(asyncWriteOutsideAction, 'loads.ts')).toEqual([
      `7: ${WRITTEN('saving(false)', 'after an `await`')}`,
      `9: \`id\` is given to \`.then()\`, which writes it ${WHY} ${LOADS('Promise.resolve(2)', 'id')}`,
    ]);
  });

  test('THANE427 knows a store’s async computed', () => {
    expect(lintFile(plainReadInAsyncComputed, 'loads.ts')).toEqual([
      `10: ${NO_WAIT('user', 'the async computed `team`')}`,
    ]);
  });
});

describe('the files the linter reads', () => {
  test('are the app’s own: not a package’s, and not the runtime’s own sources', () => {
    const root = process.cwd();
    expect(isAppSource(join(root, 'e2e', 'cart-app', 'main.ts'))).toBe(true);
    // The router writes a signal after an `await` of its own, which is no app's to mend
    expect(isAppSource(join(root, 'src', 'runtime', 'router.ts'))).toBe(false);
    expect(isAppSource(join(root, 'node_modules', 'a-package', 'index.ts'))).toBe(false);
    // An app's folder of the same name is the app's
    expect(isAppSource(join(root, 'example-apps', 'store', 'thane', 'src', 'runtime', 'api.ts'))).toBe(true);
  });
});
