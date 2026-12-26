/**
 * Thane Linter — runs each rule on the .ts files that hold what it is about (a component, a `mount()` call, a
 * `computed()`, an `action()`, a promise that is waited for: see FILES), reusing the compiler's AST.
 * Rules are functions: (sourceFile, filePath, types) → Diagnostic[], where `types` says what a called name is
 * by its type (utils/callee-kinds.ts). One check needs the project's components as well (component-selectors.ts).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from '../../bundler.js';
import { sourceCache, logger, PLUGIN_NAME, extendsComponentQuick } from '../../utils/index.js';
import { ErrorCode, hasErrors, toBuildMessage, withConfiguredSeverity, type LintSeverities } from '../../errors.js';
import { allRules } from './rules/index.js';
import { componentNames, componentSelectors } from './component-selectors.js';
import type { BuildContext, ComponentDefinition, Diagnostic } from '../../types.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';

const NAME = PLUGIN_NAME.LINTER;

/** What a file holds, by a quick look at its text: whether a rule has anything to read in it */
type Holds = (source: string) => boolean;

/** A component or a page */
const component: Holds = extendsComponentQuick;
/** A tagged template of thane's: a module of fragments, or of helpers that return one, has no component */
const template: Holds = (source) => source.includes('html`') || source.includes('css`') || component(source);
/** An import of thane or its router */
const thaneImport: Holds = (source) => /['"]thane(\/router)?['"]/.test(source) || component(source);
/** A `mount()` call: an entry point */
const mountCall: Holds = (source) => source.includes('mount(');
/** A `computed()` or a `linked()`, which a store's module may hold alone */
const computedCall: Holds = (source) => source.includes('computed(') || source.includes('linked(');
/** An `effect()` */
const effectCall: Holds = (source) => source.includes('effect(');
/** An `effect()` or an `onMount`, whose function may return a clean-up nothing calls */
const effectOrMount: Holds = (source) => effectCall(source) || source.includes('onMount');
/** An `action()` call */
const actionCall: Holds = (source) => source.includes('action(');
/** A promise that is waited for: an `await`, or a `.then()`, `.catch()` or `.finally()` */
const waits: Holds = (source) => /\bawait\b|\.\s*(?:then|catch|finally)\s*\(/.test(source);
/** Anything: a signal may come from another module, and be used in one that imports nothing of thane's */
const anything: Holds = () => true;

/** A template of thane's, or an import of a stylesheet */
const styles: Holds = (source) => template(source) || /\.css['"]/.test(source);

/** The files each rule is about. A rule that is not here is about components. */
const FILES: Readonly<Record<string, Holds>> = {
  THANE403: template,
  THANE404: template,
  THANE405: template,
  THANE433: template,
  THANE413: thaneImport,
  THANE411: mountCall,
  THANE418: computedCall,
  THANE420: computedCall,
  THANE424: computedCall,
  THANE427: computedCall,
  THANE429: computedCall,
  THANE431: computedCall,
  THANE432: computedCall,
  THANE428: effectOrMount,
  THANE435: effectCall,
  // An action is declared in one file, and awaited in another
  THANE421: (source) => actionCall(source) || waits(source),
  THANE430: actionCall,
  THANE436: actionCall,
  THANE422: waits,
  THANE423: waits,
  THANE414: anything,
  THANE434: anything,
};

/**
 * The folder of the runtime's own sources. A build reads them as TypeScript only where an app of this repository
 * maps `thane` to them; an installed thane is JavaScript.
 */
const RUNTIME_SOURCES =
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'src', 'runtime') + path.sep;

/**
 * Whether a file is the app's own to write: not a package's, which the compiler does not compile either, and not
 * the runtime's, whose router writes a signal after an `await` of its own.
 */
export const isAppSource = (file: string): boolean =>
  !file.includes('node_modules') && !path.resolve(file).startsWith(RUNTIME_SOURCES);

export interface ThaneLinterOptions {
  /**
   * The severity of each rule, by code, from thane.config.json's `lint`: `'off'` leaves a rule out,
   * `'warning'` and `'error'` replace its own severity (e.g. `{ THANE405: 'off' }`).
   */
  severities?: LintSeverities | undefined;

  /** The build's components, for the check of the selectors that mean one */
  context?: Pick<BuildContext, 'components'> | undefined;

  /** What a called name is by its type, from the build's type check; without it every answer is 'unknown' */
  types?: CalleeKinds | undefined;

  /** `thane check`: a file's errors are reported and the build goes on, to the compiler and the files it imports */
  keepGoing?: boolean | undefined;
}

export const ThaneLinterPlugin = (options: ThaneLinterOptions = {}): Plugin => {
  const { context, types = UNTYPED } = options;
  const severities = options.severities ?? {};
  // The components of the build's latest scan, by selector and by name: each rebuild scans again
  let scanned: readonly ComponentDefinition[] = [];
  let names = componentNames(scanned);

  return {
    name: NAME,
    setup(build) {
      build.onLoad({ filter: /\.ts$/ }, async (args) => {
        if (!isAppSource(args.path)) return undefined;
        const source = await sourceCache.get(args.path);
        if (!source) return undefined;

        const diagnostics: Diagnostic[] = [];
        const add = (found: Diagnostic[]): void => {
          for (const diagnostic of found) {
            const configured = withConfiguredSeverity(diagnostic, severities);
            if (configured) diagnostics.push(configured);
          }
        };

        for (const rule of allRules) {
          if (severities[rule.code] === 'off') continue;
          if (!(FILES[rule.code] ?? component)(source.source)) continue;

          add(rule.check(source.sourceFile, args.path, types));
        }
        if (context && severities[ErrorCode.COMPONENT_SELECTOR] !== 'off' && styles(source.source)) {
          if (scanned !== context.components) names = componentNames((scanned = context.components));
          const sourceOf = async ({ filePath }: ComponentDefinition) => (await sourceCache.get(filePath))?.sourceFile;
          add(await componentSelectors(source.sourceFile, names, sourceOf));
        }

        if (diagnostics.length > 0) {
          logger.diagnostics(diagnostics);

          // If any rule produced an error, fail the build for this file
          if (hasErrors(diagnostics) && !options.keepGoing) {
            return { errors: diagnostics.filter((d) => d.severity === 'error').map(toBuildMessage) };
          }
        }

        // Return undefined — don't transform the source, just lint it
        return undefined;
      });
    },
  };
};
