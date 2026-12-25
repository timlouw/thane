/**
 * What to write for a component whose template mounts the component again, as a tree does:
 *
 *   export const Tree = defineComponent<Props>(({ props }) => html`… ${Tree({ node })} …`);   // ❌
 *   export const Tree: Component<Props> = defineComponent<Props>(…);                         // ✅
 *
 * TypeScript cannot work out the type of a `const` from a value that names it. It says so in three errors, one at
 * the name and one at each function on the way to it, and none says what to write.
 */
import type * as ts from 'typescript/ast';
import type { Diagnostic } from 'typescript/sync';
import { findComponentDeclarations } from '../../utils/ast-utils.js';

/** "'{0}' implicitly has type 'any' because it … is referenced directly or indirectly in its own initializer." */
const OWN_INITIALIZER = 7022;
/** "Function implicitly has return type 'any' because it … is referenced … in one of its return expressions." */
const OWN_RETURN = 7024;

/** The errors of the type check, with one for each such component that says what to write */
export const withOwnTypeHint = (
  diagnostics: Diagnostic[],
  asWritten: (fileName: string) => ts.SourceFile | undefined,
): Diagnostic[] => {
  /** The components with an error at their name, whose functions have one that follows from it */
  const components: { fileName: string; from: number; to: number }[] = [];
  const hinted = diagnostics.map((d) => {
    const file = d.code === OWN_INITIALIZER && d.fileName ? asWritten(d.fileName) : undefined;
    const component =
      file &&
      findComponentDeclarations(file).find(
        ({ name, statement, call }) =>
          statement.pos <= d.pos && d.end <= call.pos && file.text.slice(d.pos, d.end) === name,
      );
    if (!component) return d;
    const { call, name } = component;
    components.push({ fileName: d.fileName!, from: call.pos, to: call.end });
    const props = call.typeArguments?.[0]?.getText(file).replace(/\s+/g, ' ');
    return {
      ...d,
      text:
        `'${name}' mounts itself, so TypeScript cannot work out its type. Write the type, with \`Component\` from ` +
        `'thane': \`const ${name}: Component<${props ?? '…'}> = …\`.`,
      messageChain: undefined,
    };
  });
  return hinted.filter(
    (d) =>
      d.code !== OWN_RETURN || !components.some((c) => c.fileName === d.fileName && c.from <= d.pos && d.end <= c.to),
  );
};
