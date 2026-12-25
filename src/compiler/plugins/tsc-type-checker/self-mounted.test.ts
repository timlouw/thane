/**
 * A component that mounts itself, as a tree does, and has no written type: the type check says once what to write
 * (self-mounted.ts), and what it says to write passes.
 */
import { expect, test } from 'bun:test';
import { checkExample } from '../../testing/examples.js';

const tree = (type: string) => `
import { defineComponent, html, mount, repeat, when, type Component } from 'thane';

type Stage = { name: string; next: Stage[] };
export type Any = Component<object>;

export const Tree${type} = defineComponent<{ stages: Stage[] }>(
  ({ props }) => html\`<ul>\${repeat(
    props.stages,
    (stage) => html\`<li>\${stage.name} \${when(stage.next.length > 0, html\`\${Tree({ stages: stage.next })}\`)}</li>\`,
    { key: 'name' },
  )}</ul>\`,
);

const App = defineComponent(() => html\`\${Tree({ stages: [{ name: 'Eevee', next: [] }] })}\`);
mount(App);
`;

test('one error, at the name, with the type to write', async () => {
  const printed = await checkExample(tree(''));
  expect(printed.split('\n').filter((line) => line.includes('error'))).toEqual([
    "src/main.ts:6:14 - error TS7022: 'Tree' mounts itself, so TypeScript cannot work out its type. Write the type, " +
      "with `Component` from 'thane': `const Tree: Component<{ stages: Stage[] }> = …`.",
  ]);
}, 60_000);

test('with that type the component passes', async () => {
  expect(await checkExample(tree(': Component<{ stages: Stage[] }>'))).toBe('');
}, 60_000);

test('a value of another kind that names itself keeps the words of TypeScript', async () => {
  const printed = await checkExample(
    'const first = [first];\nconst list = [1].map(() => list);\nconsole.log(first, list);\n',
  );
  expect(printed).toContain('TS7022');
  expect(printed).not.toContain('mounts itself');
}, 60_000);
