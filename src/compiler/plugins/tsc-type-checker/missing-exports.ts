/**
 * What to write for a name that a file imports from `thane` and `thane` does not export.
 *
 * TypeScript says that the name is not there, with the export whose name is closest to it, and `onMount` is closest
 * to `mount`, which is something else. A name that means one thing in Thane is given that: the setup's own hooks,
 * what another framework calls the same, and what `thane/router` exports.
 */
import { flattenDiagnosticMessage, type Diagnostic } from 'typescript/sync';

/** "Module '{0}' has no exported member '{1}'.", and the same with "Did you mean '{2}'?" */
const NO_EXPORT = new Set([2305, 2724]);

const same = (name: string): string => `Import \`${name}\`, which is Thane's name for it.`;
const hook = (name: string): string =>
  `\`${name}\` is no import: return it from the setup, \`return { template, ${name}: () => { … } }\`.`;
const fromRouter = (name: string): string => `Import it from the router: \`import { ${name} } from 'thane/router'\`.`;

const WRITE_INSTEAD: ReadonlyMap<string, string> = new Map([
  ...['onMount', 'onDestroy'].map((name) => [name, hook(name)] as const),
  ...['createSignal', 'useState', 'state'].map((name) => [name, same('signal')] as const),
  ...['createMemo', 'useMemo', 'derived', 'memo'].map((name) => [name, same('computed')] as const),
  ...['createEffect', 'useEffect', 'watchEffect', 'autorun'].map((name) => [name, same('effect')] as const),
  ...['createRef', 'useRef'].map((name) => [name, same('ref')] as const),
  ...['Show', 'If', 'whenElse'].map((name) => [name, same('when')] as const),
  ...['For', 'Index', 'each'].map((name) => [name, same('repeat')] as const),
  ...['navigate', 'navigateBack', 'currentPath', 'href', 'defineRoutes', 'setMeta', 'viewTransition'].map(
    (name) => [name, fromRouter(name)] as const,
  ),
]);

/** A diagnostic of the type check, with what to write in place of TypeScript's guess where Thane has it */
export const withExportHint = (diagnostic: Diagnostic): Diagnostic => {
  if (!NO_EXPORT.has(diagnostic.code)) return diagnostic;
  const text = flattenDiagnosticMessage(diagnostic, ' ');
  const name = /^(?:Module )?'"thane"' has no exported member (?:named )?'([\w$]+)'\./.exec(text)?.[1];
  const instead = name && WRITE_INSTEAD.get(name);
  return instead
    ? {
        ...diagnostic,
        text: `Module '"thane"' has no exported member named '${name}'. ${instead}`,
        messageChain: undefined,
      }
    : diagnostic;
};
