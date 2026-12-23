/**
 * Hardening app: one probe component per defect found by probing the compiler and runtime.
 *
 * `/?probe=<id>` mounts that one probe into #app, so every test sees only its own component, styles
 * and errors. `&manual=1` skips the mount, for tests that measure state before mounting and call
 * `window.__mountProbe()` themselves. `&target=body` mounts into document.body instead of #app. A mount
 * that throws is recorded in `window.__mountErrors`.
 */
import { mount, type Component } from 'thane';
import { HardeningAttributeLeftOut } from './probes/attribute-left-out.js';
import { HardeningBackslashEscape } from './probes/backslash-escape.js';
import { HardeningBodyMount } from './probes/body-mount.js';
import { HardeningBranchPositions } from './probes/branch-positions.js';
import { HardeningChildHosts } from './probes/child-hosts.js';
import { HardeningChildSameId } from './probes/child-same-id.js';
import { HardeningComponentRowTemplate } from './probes/component-row-template.js';
import { HardeningComponentRowsInWhen } from './probes/component-rows-in-when.js';
import { HardeningComputedShownLate } from './probes/computed-shown-late.js';
import { HardeningComputedThrows } from './probes/computed-throws.js';
import { HardeningControlFlow } from './probes/control-flow.js';
import { HardeningCssCommentQuote } from './probes/css-comment-quote.js';
import { HardeningCssNamespace } from './probes/css-namespace.js';
import { HardeningDestroyRows } from './probes/destroy-rows.js';
import { HardeningDuplicateIds } from './probes/duplicate-ids.js';
import { HardeningEmptyIdEvent } from './probes/empty-id-event.js';
import { HardeningFirstValues } from './probes/first-values.js';
import { HardeningForeignContent } from './probes/foreign-content.js';
import { HardeningMarkupText } from './probes/markup-text.js';
import { HardeningReturnedShapes } from './probes/returned-shapes.js';
import { HardeningTemplateCode } from './probes/template-code.js';
import { HardeningWhenChain } from './probes/when-chain.js';
import { HardeningFragments } from './probes/fragments.js';
import { HardeningHeldFirstValues } from './probes/held-first-values.js';
import { HardeningHelperCalls } from './probes/helper-calls.js';
import { HardeningHelperReturn } from './probes/helper-return.js';
import { HardeningHiddenRows } from './probes/hidden-rows.js';
import { HardeningHiddenTextBranch } from './probes/hidden-text-branch.js';
import { HardeningHostCompound } from './probes/host-compound.js';
import { HardeningHostContext } from './probes/host-context.js';
import { HardeningHyphenatedTag } from './probes/hyphenated-tag.js';
import { HardeningImportedFragments } from './probes/imported-fragments.js';
import { HardeningIndexChildProps } from './probes/index-child-props.js';
import { HardeningLinkedField } from './probes/linked-field.js';
import { HardeningLiteralInText } from './probes/literal-in-text.js';
import { HardeningLiveProps } from './probes/live-props.js';
import { HardeningMultiRootBranch } from './probes/multi-root-branch.js';
import { HardeningNestedListRowRoot } from './probes/nested-list-row-root.js';
import { HardeningNestedLists } from './probes/nested-lists.js';
import { HardeningNestedRowEvent } from './probes/nested-row-event.js';
import { HardeningNestedRowWhen } from './probes/nested-row-when.js';
import { HardeningNestedWhenElseChild } from './probes/nested-when-else-child.js';
import { HardeningNarrowing } from './probes/narrowing.js';
import { HardeningPreWhitespace } from './probes/pre-whitespace.js';
import { HardeningQuotesInAttrs } from './probes/quotes-in-attrs.js';
import { HardeningRebuiltMarkup } from './probes/rebuilt-markup.js';
import { HardeningReorderBeforeAnchor } from './probes/reorder-before-anchor.js';
import { HardeningRootList } from './probes/root-list.js';
import { HardeningRowChildAfterWhen } from './probes/row-child-after-when.js';
import { HardeningRowChildInWhen } from './probes/row-child-in-when.js';
import { HardeningRowChildProps } from './probes/row-child-props.js';
import { HardeningRowClosures } from './probes/row-closures.js';
import { HardeningEventModifiers } from './probes/event-modifiers.js';
import { HardeningRowEvents } from './probes/row-events.js';
import { HardeningOwnership } from './probes/ownership.js';
import { HardeningElementRefs } from './probes/element-refs.js';
import { HardeningSlots } from './probes/slots.js';
import { HardeningBindAndClass } from './probes/bind-and-class.js';
import { HardeningRowSignalAttributes } from './probes/row-signal-attributes.js';
import { HardeningRowDirectives } from './probes/row-directives.js';
import { HardeningRowMethodCall } from './probes/row-method-call.js';
import { HardeningRowTextSpace } from './probes/row-text-space.js';
import { HardeningRowWhenAttribute } from './probes/row-when-attribute.js';
import { HardeningRowWhenChild } from './probes/row-when-child.js';
import { HardeningRowWhenElseEvent } from './probes/row-when-else-event.js';
import { HardeningRowWhenRepeat } from './probes/row-when-repeat.js';
import { HardeningRowConstants } from './probes/row-constants.js';
import { HardeningRowWhenComputed } from './probes/row-when-computed.js';
import { HardeningRowWhenSignal } from './probes/row-when-signal.js';
import { HardeningSelectOptions } from './probes/select-options.js';
import { HardeningSeveralComponents } from './probes/several-components.js';
import { HardeningSignalItemBindings } from './probes/signal-item-bindings.js';
import { HardeningSignalRows } from './probes/signal-rows.js';
import { HardeningSignalsByType } from './probes/signals-by-type.js';
import { HardeningStaticSibling } from './probes/static-sibling.js';
import { HardeningTrackedBindings } from './probes/tracked-bindings.js';
import { HardeningTrackedThrows } from './probes/tracked-throws.js';
import { HardeningTextNextToElements } from './probes/text-next-to-elements.js';
import { HardeningTextPositions } from './probes/text-positions.js';
import { HardeningTopLevelBranches } from './probes/top-level-branches.js';
import { HardeningWriteInComputed, HardeningWriteInComputedLater } from './probes/write-in-computed.js';

const probes: Record<string, Component<any>> = {
  backslashEscape: HardeningBackslashEscape,
  bodyMount: HardeningBodyMount,
  branchPositions: HardeningBranchPositions,
  childHosts: HardeningChildHosts,
  childSameId: HardeningChildSameId,
  componentRowTemplate: HardeningComponentRowTemplate,
  componentRowsInWhen: HardeningComponentRowsInWhen,
  computedShownLate: HardeningComputedShownLate,
  computedThrows: HardeningComputedThrows,
  controlFlow: HardeningControlFlow,
  cssCommentQuote: HardeningCssCommentQuote,
  cssNamespace: HardeningCssNamespace,
  destroyRows: HardeningDestroyRows,
  duplicateIds: HardeningDuplicateIds,
  emptyIdEvent: HardeningEmptyIdEvent,
  firstValues: HardeningFirstValues,
  attributeLeftOut: HardeningAttributeLeftOut,
  foreignContent: HardeningForeignContent,
  markupText: HardeningMarkupText,
  returnedShapes: HardeningReturnedShapes,
  templateCode: HardeningTemplateCode,
  whenChain: HardeningWhenChain,
  fragments: HardeningFragments,
  heldFirstValues: HardeningHeldFirstValues,
  helperCalls: HardeningHelperCalls,
  helperReturn: HardeningHelperReturn,
  hiddenRows: HardeningHiddenRows,
  hiddenTextBranch: HardeningHiddenTextBranch,
  hostCompound: HardeningHostCompound,
  hostContext: HardeningHostContext,
  hyphenatedTag: HardeningHyphenatedTag,
  importedFragments: HardeningImportedFragments,
  indexChildProps: HardeningIndexChildProps,
  linkedField: HardeningLinkedField,
  literalInText: HardeningLiteralInText,
  liveProps: HardeningLiveProps,
  multiRootBranch: HardeningMultiRootBranch,
  nestedListRowRoot: HardeningNestedListRowRoot,
  nestedLists: HardeningNestedLists,
  nestedRowEvent: HardeningNestedRowEvent,
  nestedRowWhen: HardeningNestedRowWhen,
  nestedWhenElseChild: HardeningNestedWhenElseChild,
  narrowing: HardeningNarrowing,
  preWhitespace: HardeningPreWhitespace,
  quotesInAttrs: HardeningQuotesInAttrs,
  rebuiltMarkup: HardeningRebuiltMarkup,
  reorderBeforeAnchor: HardeningReorderBeforeAnchor,
  rootList: HardeningRootList,
  rowChildAfterWhen: HardeningRowChildAfterWhen,
  rowChildInWhen: HardeningRowChildInWhen,
  rowChildProps: HardeningRowChildProps,
  rowClosures: HardeningRowClosures,
  eventModifiers: HardeningEventModifiers,
  rowEvents: HardeningRowEvents,
  ownership: HardeningOwnership,
  elementRefs: HardeningElementRefs,
  slots: HardeningSlots,
  bindAndClass: HardeningBindAndClass,
  rowSignalAttributes: HardeningRowSignalAttributes,
  rowDirectives: HardeningRowDirectives,
  rowMethodCall: HardeningRowMethodCall,
  rowTextSpace: HardeningRowTextSpace,
  rowWhenAttribute: HardeningRowWhenAttribute,
  rowWhenChild: HardeningRowWhenChild,
  rowWhenElseEvent: HardeningRowWhenElseEvent,
  rowWhenRepeat: HardeningRowWhenRepeat,
  rowConstants: HardeningRowConstants,
  rowWhenComputed: HardeningRowWhenComputed,
  rowWhenSignal: HardeningRowWhenSignal,
  selectOptions: HardeningSelectOptions,
  severalComponents: HardeningSeveralComponents,
  signalItemBindings: HardeningSignalItemBindings,
  signalRows: HardeningSignalRows,
  signalsByType: HardeningSignalsByType,
  staticSibling: HardeningStaticSibling,
  trackedBindings: HardeningTrackedBindings,
  trackedThrows: HardeningTrackedThrows,
  textNextToElements: HardeningTextNextToElements,
  textPositions: HardeningTextPositions,
  topLevelBranches: HardeningTopLevelBranches,
  writeInComputed: HardeningWriteInComputed,
  writeInComputedLater: HardeningWriteInComputedLater,
};

const win = window as any;
const params = new URLSearchParams(location.search);
const probeId = params.get('probe') ?? '';
win.__mountErrors = [];

win.__mountProbe = (): boolean => {
  const component = probes[probeId];
  // `&target=body` mounts into document.body, after the nodes the page already has
  const target = params.get('target') === 'body' ? document.body : document.getElementById('app');
  if (!component || !target) {
    win.__mountErrors.push(`unknown probe "${probeId}"`);
    return false;
  }
  try {
    win.__handle = mount(component, { target });
    return true;
  } catch (error) {
    win.__mountErrors.push(String(error));
    return false;
  }
};

if (params.get('manual') !== '1') win.__mountProbe();
win.__ready = true;
