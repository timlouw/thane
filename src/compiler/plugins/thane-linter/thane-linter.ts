/**
 * Thane Linter — runs on every .ts file that holds what a rule is about (a component, a `mount()` call, a
 * `computed()`), reusing the compiler's AST.
 * Rules are functions: (sourceFile, filePath, types) → Diagnostic[], where `types` says what a called name is
 * by its type (utils/callee-kinds.ts).
 */

import type { Plugin } from 'esbuild';
import { sourceCache, logger, PLUGIN_NAME, extendsComponentQuick } from '../../utils/index.js';
import { hasErrors, toBuildMessage, withConfiguredSeverity, type LintSeverities } from '../../errors.js';
import { allRules } from './rules/index.js';
import type { Diagnostic } from '../../types.js';
import type { LintRuleDefinition } from './rules/types.js';
import { UNTYPED, type CalleeKinds } from '../../utils/callee-kinds.js';

const NAME = PLUGIN_NAME.LINTER;

/** Rule codes that apply to entry-point files (mount() calls), not just component files */
const ENTRY_POINT_RULES = new Set(['THANE411']);

/** Quick string check for files that contain mount() calls */
const hasMountCall = (source: string): boolean => source.includes('mount(');

/** Rule codes about a computed itself, which apply to every file that creates one: a store module is such a file */
const COMPUTED_RULES = new Set(['THANE418', 'THANE429']);

/** Quick string check for files that contain computed() calls */
const hasComputedCall = (source: string): boolean => source.includes('computed(');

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
        const source = await sourceCache.get(args.path);
        if (!source) return undefined;

        const isComponent = extendsComponentQuick(source.source);
        const isEntryPoint = hasMountCall(source.source);
        const hasComputed = hasComputedCall(source.source);

        // Skip files that hold nothing a rule is about
        if (!isComponent && !isEntryPoint && !hasComputed) return undefined;

        const diagnostics: Diagnostic[] = [];

        for (const rule of rules) {
          if (severities[rule.meta.code] === 'off') continue;

          // An entry-point rule runs on entry files, a rule about computeds on files that create one, and
          // every other rule on component files
          const code = rule.meta.code;
          const applies = ENTRY_POINT_RULES.has(code)
            ? isEntryPoint
            : COMPUTED_RULES.has(code)
              ? hasComputed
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
