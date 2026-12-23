/**
 * A name that is imported from `thane` and that `thane` does not export: the type check says so, and the build
 * says what to write in place of TypeScript's nearest name (missing-exports.ts).
 */
import { expect, test } from 'bun:test';
import { checkExample } from '../../testing/examples.js';

test('the hooks of a setup, what another framework calls the same, and what the router exports', async () => {
  const names = ['onMount', 'onDestroy', 'useState', 'createMemo', 'useEffect', 'For', 'navigate', 'somethingElse'];
  const printed = await checkExample(
    `import {\n${names.map((name) => `  ${name},\n`).join('')}} from 'thane';\nconsole.log(${names.join(', ')});\n`,
  );
  const said = Object.fromEntries(
    printed.split('\n').flatMap((line) => {
      const at = /^src\/main\.ts:(\d+):\d+ - error TS\d+: .*? member (?:named )?'\w+'\. ?(.*)$/.exec(line);
      return at ? [[names[Number(at[1]) - 2]!, at[2]!]] : [];
    }),
  );
  expect(said).toEqual({
    onMount: '`onMount` is no import: return it from the setup, `return { template, onMount: () => { … } }`.',
    onDestroy: '`onDestroy` is no import: return it from the setup, `return { template, onDestroy: () => { … } }`.',
    useState: "Import `signal`, which is Thane's name for it.",
    createMemo: "Import `computed`, which is Thane's name for it.",
    useEffect: "Import `effect`, which is Thane's name for it.",
    For: "Import `repeat`, which is Thane's name for it.",
    navigate: "Import it from the router: `import { navigate } from 'thane/router'`.",
    // Nothing of Thane's: TypeScript's own words
    somethingElse: '',
  });
}, 60_000);
