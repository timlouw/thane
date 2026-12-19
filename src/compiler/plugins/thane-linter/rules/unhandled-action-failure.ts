/**
 * THANE421 — unhandled-action-failure
 *
 * A call of an action never rejects: what its function threw is in the action's `error()`, and nowhere else. An
 * action whose `error()` nothing reads fails with nothing on the page and nothing reported.
 *
 *   const save = action(async () => api.save(form()));
 *   html`<button @click=${save()}>Save</button>`                               // ❌ and when it fails?
 *
 *   html`
 *     <button @click=${save()} disabled=${save.pending()}>Save</button>
 *     ${when(save.error(), html`<p>${save.error()?.message}</p>`)}             // ✅
 *   `
 *
 * Reported where the action is declared, `const save = action(…)`, when nothing reads its `error`.
 *
 * The reads are those of every file, from the build's type check. An action that is handed on (a prop, an
 * argument, a member of an object) may have its `error()` read wherever it arrives, and is not reported. Without
 * a type check the rule knows the one file, and says nothing of an action the file exports.
 */

import ts from 'typescript';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { UNTYPED, type CalleeKinds } from '../../../utils/callee-kinds.js';
import { FN } from '../../../utils/constants.js';
import { createReporter } from './lint-utils.js';
import { declaredBy, isThanes, usesOf } from './async-utils.js';

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.UNHANDLED_ACTION_FAILURE, 'error');
  if (!isThanes(sourceFile, FN.ACTION)) return diagnostics;

  const actions = declaredBy(
    sourceFile,
    (call) => ts.isIdentifier(call.expression) && call.expression.text === FN.ACTION && call.arguments.length > 0,
  );

  for (const { name } of actions) {
    const uses = usesOf(name, sourceFile, filePath, types);
    if (!uses || uses.has('error') || uses.has('passed')) continue;
    const written = snippet(name.text, 32);
    report(
      name,
      `\`${written}\` is an action whose \`error()\` nothing reads, so a call of it that fails shows nothing.`,
      `Show it where the action is called: \`\${when(${written}.error(), html\`<p>Not saved</p>\`)}\`.`,
    );
  }
  return diagnostics;
};

export const unhandledActionFailure: LintRuleDefinition = {
  meta: {
    code: ErrorCode.UNHANDLED_ACTION_FAILURE,
    name: 'unhandled-action-failure',
    severity: 'error',
    description: 'What an action threw is in its error(), and nowhere else: something reads it.',
  },
  check,
};
