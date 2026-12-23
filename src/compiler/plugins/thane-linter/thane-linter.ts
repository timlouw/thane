/**
 * Thane Linter — runs on every .ts file that holds what a rule is about (a component, a `mount()` call, a
 * `computed()`, an `action()`, a promise that is waited for), reusing the compiler's AST.
 * Rules are functions: (sourceFile, filePath, types) → Diagnostic[], where `types` says what a called name is
 * by its type (utils/callee-kinds.ts).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from '../../bundler.js';
import { sourceCache, logger, PLUGIN_NAME, extendsComponentQuick } from '../../utils/index.js';
import { hasErrors, toBuildMessage, withConfiguredSeverity, type LintSeverities } from '../../errors.js';
import { allRules } from './rules/index.js';
import type { Diagnostic } from '../../types.js';
import type { LintRuleDefinition } from './rules/types.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';

const NAME = PLUGIN_NAME.LINTER;

/**
 * Rule codes about a template itself, which apply to every file that holds one: a module of fragments or of
 * helpers that return a template is such a file, and it has no component
 */
const TEMPLATE_RULES = new Set(['THANE403', 'THANE404', 'THANE405', 'THANE414', 'THANE433']);

/** Quick string check for files that hold a tagged template of thane's */
const hasTemplate = (source: string): boolean => source.includes('html`') || source.includes('css`');

/** Rule codes about how thane is imported, which apply to every file that imports it */
const IMPORT_RULES = new Set(['THANE413']);

/** Quick string check for files that import thane */
const importsThane = (source: string): boolean => source.includes("'thane'") || source.includes('"thane"');

/** Rule codes that apply to entry-point files (mount() calls), not just component files */
const ENTRY_POINT_RULES = new Set(['THANE411']);

/** Quick string check for files that contain mount() calls */
const hasMountCall = (source: string): boolean => source.includes('mount(');

/** Rule codes about a computed itself, which apply to every file that creates one: a store module is such a file */
const COMPUTED_RULES = new Set(['THANE418', 'THANE420', 'THANE424', 'THANE427', 'THANE429', 'THANE431', 'THANE432']);

/** Quick string check for files that contain computed() calls */
const hasComputedCall = (source: string): boolean => source.includes('computed(') || source.includes('linked(');

/** Rule codes about an effect itself, which apply to every file that creates one */
const EFFECT_RULES = new Set(['THANE428']);

/** Quick string check for files that contain effect() calls */
const hasEffectCall = (source: string): boolean => source.includes('effect(');

/** Rule codes about an action itself, which apply to every file that creates one */
const ACTION_RULES = new Set(['THANE421', 'THANE430']);

/** Quick string check for files that contain action() calls */
const hasActionCall = (source: string): boolean => source.includes('action(');

/** Rule codes about what is written once a promise has settled, which apply to every file that waits for one */
const SETTLED_RULES = new Set(['THANE422', 'THANE423']);

/** Quick check for files that wait for a promise: an `await`, or a `.then()`, `.catch()` or `.finally()` */
const waitsForPromise = (source: string): boolean => /\bawait\b|\.\s*(?:then|catch|finally)\s*\(/.test(source);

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
   * Extra rules to append to the built-in set.
   * Useful for project-specific conventions.
   */
  extraRules?: LintRuleDefinition[];

  /**
   * The severity of each rule, by code, from thane.config.json's `lint`: `'off'` leaves a rule out,
   * `'warning'` and `'error'` replace its own severity (e.g. `{ THANE405: 'off' }`).
   */
  severities?: LintSeverities | undefined;

  /** What a called name is by its type, from the build's type check; without it every answer is 'unknown' */
  types?: CalleeKinds | undefined;

  /** `thane check`: a file's errors are reported and the build goes on, to the compiler and the files it imports */
  keepGoing?: boolean | undefined;
}

export const ThaneLinterPlugin = (options: ThaneLinterOptions = {}): Plugin => {
  const types = options.types ?? UNTYPED;
  const rules: readonly LintRuleDefinition[] = options.extraRules ? [...allRules, ...options.extraRules] : allRules;

  const severities = options.severities ?? {};

  return {
    name: NAME,
    setup(build) {
      build.onLoad({ filter: /\.ts$/ }, async (args) => {
        if (!isAppSource(args.path)) return undefined;
        const source = await sourceCache.get(args.path);
        if (!source) return undefined;

        const isComponent = extendsComponentQuick(source.source);
        const isEntryPoint = hasMountCall(source.source);
        const hasComputed = hasComputedCall(source.source);
        const hasEffect = hasEffectCall(source.source);
        const hasAction = hasActionCall(source.source);
        const waits = waitsForPromise(source.source);
        const templates = isComponent || hasTemplate(source.source);
        const imports = isComponent || importsThane(source.source);

        // Skip files that hold nothing a rule is about
        if (!imports && !templates && !isEntryPoint && !hasComputed && !hasEffect && !hasAction && !waits) {
          return undefined;
        }

        const diagnostics: Diagnostic[] = [];

        for (const rule of rules) {
          if (severities[rule.meta.code] === 'off') continue;

          // An entry-point rule runs on entry files, a rule about templates on files that hold one, a rule about
          // computeds, effects or actions on files that create one, a rule about a settled promise on files that
          // wait for one, and every other rule on component files
          const code = rule.meta.code;
          const applies = ENTRY_POINT_RULES.has(code)
            ? isEntryPoint
            : TEMPLATE_RULES.has(code)
              ? templates
              : IMPORT_RULES.has(code)
                ? imports
                : COMPUTED_RULES.has(code)
                  ? hasComputed
                  : EFFECT_RULES.has(code)
                    ? hasEffect
                    : ACTION_RULES.has(code)
                      ? hasAction
                      : SETTLED_RULES.has(code)
                        ? waits
                        : isComponent;
          if (!applies) continue;

          for (const diagnostic of rule.check(source.sourceFile, args.path, types)) {
            const configured = withConfiguredSeverity(diagnostic, severities);
            if (configured) diagnostics.push(configured);
          }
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
