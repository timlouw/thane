/**
 * THANE420 — unhandled-async-failure
 *
 * An async computed that fails keeps its last value, or none, and says so in `error()`. Where it is shown and
 * nothing shows that, the page stays as it was: on "loading" for a first load, on the old value for a reload.
 *
 *   const user = computed(async (signal) => api.user(id(), signal));
 *   html`${when(user, (u) => html`<h1>${u.name}</h1>`, { loading: html`<p>Loading…</p>` })}`   // ❌ and when it fails?
 *
 *   html`${when(user, (u) => html`<h1>${u.name}</h1>`, {                                        // ✅
 *     loading: html`<p>Loading…</p>`,
 *     failed: html`<p>${user.error()?.message}</p>`,
 *   })}`
 *
 * Reported where the computed is declared, `const user = computed(async …)`, when a template shows it (reads it,
 * its `loading()`, or gives it to `when()`) and nothing gives its failure somewhere to go: no `when()` of it has a
 * `failed` template, nothing reads its `error()`, and nothing waits for its `load()`, which rejects with the
 * failure.
 *
 * And when it is read again while it is shown, with a `failed` template as all there is for a failure: a read of
 * the same thing that fails leaves what loaded on screen (`failed` is for a value there is none for), so the
 * failure of `user.reload()`, or of the reload after an action's `user.optimistic()`, would show nowhere.
 *
 *   html`${when(user, ready, { failed })}<button @click=${user.reload()}>Refresh</button>`   // ❌ and when that fails?
 *   html`${when(user, ready, { failed })}${when(user.error(), (error) => html`<p>${error.message}</p>`)}…`   // ✅
 *
 * A `reload()` in the `failed` template itself is a retry of a load that gave nothing, and is no second read. And
 * a `when()` in a branch of a condition on the computed's `loading()`, which shows loading on every run, shows
 * `failed` for every failure: that one is enough.
 *
 * An async computed that catches its own failures and gives them as a part of its value never fails, and is not
 * reported (givesItsFailures). One whose `catch` gives nothing, or an empty list, is: the page then shows a failure
 * as if there were nothing to show. One that throws the failure of its first load, for the `failed` template, and gives
 * a later one in its value (givesLaterFailures) is not asked to show `error()` for the second.
 *
 *   const user = computed(async (signal) => {
 *     try { return { user: await api.user(id(), signal) }; } catch (error) { return { problem: `${error}` }; }  // ✅
 *   });
 *
 * The uses are those of every file, from the build's type check. A computed that is handed on (a prop, an
 * argument, a member of an object) may be shown with its failure wherever it arrives, and is not reported.
 * Without a type check the rule knows the one file, and says nothing of a computed the file exports.
 */

import { ErrorCode, snippet } from '../../../errors.js';
import { bare, isAsyncComputedCall, isFunctionCall } from '../../../utils/ast-utils.js';
import { FN } from '../../../utils/constants.js';
import { lintRule } from './lint-utils.js';
import { declaredBy, usesOf } from './async-utils.js';
import { givesItsFailures, givesLaterFailures } from './own-failures.js';

export const unhandledAsyncFailure = lintRule(ErrorCode.UNHANDLED_ASYNC_FAILURE, 'error', ({ report, ...file }) => {
  // An async computed by its function, or, for a function given by name, by the type of the call
  const asyncComputeds = declaredBy(
    file.sourceFile,
    (call) =>
      isAsyncComputedCall(call) || (isFunctionCall(call, FN.COMPUTED) && file.kindOf(call) === 'async-computed'),
  );

  for (const { name, call } of asyncComputeds) {
    const load = call.arguments[0] && bare(call.arguments[0]);
    if (givesItsFailures(load)) continue;
    const uses = usesOf(name, file);
    if (!uses || !uses.has('shown')) continue;
    if (uses.has('error') || uses.has('load') || uses.has('passed') || uses.has('failed')) continue;
    const written = snippet(name.text, 24);
    if (!uses.has('kept')) {
      report(
        name,
        `\`${written}\` is shown in a template, and nothing shows that it failed: no \`failed\` template, and no read of \`${written}.error()\`.`,
        `Give its \`when()\` one, \`when(${written}, ready, { loading, failed })\`, or show \`${written}.error()\`.`,
      );
    } else if (uses.has('reread') && !givesLaterFailures(load)) {
      report(
        name,
        `\`${written}\` is read again while it is shown, and a read that fails then keeps what loaded on screen: nothing says that it failed.`,
        `Show \`${written}.error()\` outside the \`failed\` template: \`\${when(${written}.error(), (error) => html\`<p>\${error.message}</p>\`)}\`.`,
      );
    }
  }
});
