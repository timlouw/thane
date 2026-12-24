/**
 * What the type checker says of the forms an API takes and of those it refuses: each form is the body of a function
 * in one file, which is not on disk, after the lines that all of them share.
 */
import { join } from 'node:path';
import { ModuleKind, ModuleResolutionKind, ScriptTarget, flattenDiagnosticMessage } from 'typescript/sync';
import { createProgram, slashes } from '../typescript.js';

/** The options of a program that checks a source against the ES and DOM libraries */
export const CHECK_OPTIONS = {
  strict: true,
  noEmit: true,
  target: ScriptTarget.ES2022,
  module: ModuleKind.ESNext,
  moduleResolution: ModuleResolutionKind.Bundler,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
  types: [],
  skipLibCheck: true,
};

/** A type error: what it says, and the source from where it starts */
export interface CaseError {
  says: string;
  at: string;
}

/**
 * The type errors of each case, by the case's name; those of the shared lines are under `setup`. `declarations` is
 * one more file of the program, as the build generates one. The check runs once, when the first case is asked for.
 */
export const typeCases = (
  setup: readonly string[],
  cases: ReadonlyArray<readonly [name: string, body: string]>,
  declarations?: string,
): ((name: string) => CaseError[]) => {
  const folder = slashes(join(import.meta.dir, 'type-cases'));
  const usage = `${folder}/usage.ts`;

  const check = (): Map<string, CaseError[]> => {
    let text = `${setup.join('\n')}\n`;
    const starts = cases.map(([name, body], index) => {
      const start = text.length;
      text += `export function case${index}() {\n  ${body}\n}\n`;
      return { name, start };
    });
    const files = new Map([[usage, text]]);
    if (declarations) files.set(`${folder}/generated.d.ts`, declarations);

    const { program, end } = createProgram([...files.keys()], CHECK_OPTIONS, files);
    const found = new Map<string, CaseError[]>();
    for (const error of [...program.getSyntacticDiagnostics(usage), ...program.getSemanticDiagnostics(usage)]) {
      const name = starts.findLast(({ start }) => start <= error.pos)?.name ?? 'setup';
      const one = { says: flattenDiagnosticMessage(error, '\n'), at: text.slice(error.pos) };
      found.set(name, [...(found.get(name) ?? []), one]);
    }
    end();
    return found;
  };

  let found: Map<string, CaseError[]> | undefined;
  return (name) => (found ??= check()).get(name) ?? [];
};
