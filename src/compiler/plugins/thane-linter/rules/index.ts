/**
 * The lint rules, in the order they run.
 *
 * To add a new rule:
 * 1. Create a file in this directory that exports a `lintRule(…)`. Its `report(node, message, fix)` takes
 *    what is wrong and what to write instead, one sentence each, of at most 160 characters; source text a sentence
 *    quotes goes through `snippet()`.
 * 2. Import it below, and add it to `allRules`.
 * 3. Give it a fixture in testing/diagnostic-shape.test.ts, and an entry in docs/lint-rules.md under the anchor of
 *    its code (`<a id="thane403"></a>`), which is where its diagnostics link to.
 */

import { noDefaultExportComponent } from './no-default-export-component.js';
import { requireConstTaggedTemplates } from './require-const-tagged-templates.js';
import { noNestedHtmlTags } from './no-nested-html-tags.js';
import { noConditionalTemplateInit } from './no-conditional-template-init.js';
import { componentConstDeclaration } from './component-const-declaration.js';
import { noAliasedComponentExport } from './no-aliased-component-export.js';
import { duplicateMountTarget } from './duplicate-mount-target.js';
import { singleReturnObject } from './single-return-object.js';
import { noAliasedThaneImport } from './no-aliased-thane-import.js';
import { noUncalledSignal } from './no-uncalled-signal.js';
import { noUnknownComponentKey } from './no-unknown-component-key.js';
import { noSnapshotInTemplate } from './no-snapshot-in-template.js';
import { noWriteInComputed } from './no-write-in-computed.js';
import { unhandledAsyncFailure } from './unhandled-async-failure.js';
import { unhandledActionFailure } from './unhandled-action-failure.js';
import { staleWriteAfterAwait } from './stale-write-after-await.js';
import { asyncWriteOutsideAction } from './async-write-outside-action.js';
import { fetchWithoutSignal } from './fetch-without-signal.js';
import { plainReadInAsyncComputed } from './plain-read-in-async-computed.js';
import { asyncComputedByName } from './async-computed-by-name.js';
import { noReturnedCleanup } from './no-returned-cleanup.js';
import { optimisticReadsItsComputed } from './optimistic-reads-its-computed.js';
import { computedReadsLaterDeclaration } from './computed-reads-later-declaration.js';
import { noSignalInComputed } from './no-signal-in-computed.js';
import { valueAsText } from './value-as-text.js';
import { noChangeInPlace } from './no-change-in-place.js';
import { noEndlessEffect } from './no-endless-effect.js';
import { loadInAction } from './load-in-action.js';
import type { LintRule } from './lint-utils.js';

/**
 * All built-in lint rules, in registration order.
 * The linter plugin runs every rule in this array.
 */
export const allRules: readonly LintRule[] = [
  noDefaultExportComponent,
  requireConstTaggedTemplates,
  noNestedHtmlTags,
  noConditionalTemplateInit,
  componentConstDeclaration,
  noAliasedComponentExport,
  duplicateMountTarget,
  singleReturnObject,
  noAliasedThaneImport,
  noUncalledSignal,
  noUnknownComponentKey,
  noSnapshotInTemplate,
  noWriteInComputed,
  unhandledAsyncFailure,
  unhandledActionFailure,
  staleWriteAfterAwait,
  asyncWriteOutsideAction,
  fetchWithoutSignal,
  plainReadInAsyncComputed,
  asyncComputedByName,
  noReturnedCleanup,
  optimisticReadsItsComputed,
  computedReadsLaterDeclaration,
  noSignalInComputed,
  valueAsText,
  noChangeInPlace,
  noEndlessEffect,
  loadInAction,
];
