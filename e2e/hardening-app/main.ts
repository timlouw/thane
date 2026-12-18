/**
 * Hardening app: one probe component per defect found by probing the compiler and runtime.
 *
 * `/?probe=<id>` mounts that one probe into #app, so every test sees only its own component, styles
 * and errors. `&manual=1` skips the mount, for tests that measure state before mounting and call
 * `window.__mountProbe()` themselves. `&target=body` mounts into document.body instead of #app. A mount
 * that throws is recorded in `window.__mountErrors`.
 */
import { mount, type Component } from 'thane';
import { AttributeLeftOut } from './probes/attribute-left-out.js';
import { BackslashEscape } from './probes/backslash-escape.js';
import { BodyMount } from './probes/body-mount.js';
import { BranchPositions } from './probes/branch-positions.js';
import { ChildHosts } from './probes/child-hosts.js';
import { ChildSameId } from './probes/child-same-id.js';
import { ComponentRowTemplate } from './probes/component-row-template.js';
import { ComponentRowsInWhen } from './probes/component-rows-in-when.js';
import { ComputedShownLate } from './probes/computed-shown-late.js';
import { ComputedThrows } from './probes/computed-throws.js';
import { ControlFlow } from './probes/control-flow.js';
import { CssCommentQuote } from './probes/css-comment-quote.js';
import { CssNamespace } from './probes/css-namespace.js';
import { DestroyRows } from './probes/destroy-rows.js';
import { DuplicateIds } from './probes/duplicate-ids.js';
import { EmptyIdEvent } from './probes/empty-id-event.js';
import { FirstValues } from './probes/first-values.js';
import { WhenChain } from './probes/when-chain.js';
import { Fragments } from './probes/fragments.js';
import { HeldFirstValues } from './probes/held-first-values.js';
import { HelperCalls } from './probes/helper-calls.js';
import { HelperReturn } from './probes/helper-return.js';
import { HiddenRows } from './probes/hidden-rows.js';
import { HiddenTextBranch } from './probes/hidden-text-branch.js';
import { HostCompound } from './probes/host-compound.js';
import { HostContext } from './probes/host-context.js';
import { HyphenatedTag } from './probes/hyphenated-tag.js';
import { ImportedFragments } from './probes/imported-fragments.js';
import { IndexChildProps } from './probes/index-child-props.js';
import { LinkedField } from './probes/linked-field.js';
import { LiteralInText } from './probes/literal-in-text.js';
import { LiveProps } from './probes/live-props.js';
import { MultiRootBranch } from './probes/multi-root-branch.js';
import { NestedListRowRoot } from './probes/nested-list-row-root.js';
import { NestedLists } from './probes/nested-lists.js';
import { NestedRowEvent } from './probes/nested-row-event.js';
import { NestedRowWhen } from './probes/nested-row-when.js';
import { NestedWhenElseChild } from './probes/nested-when-else-child.js';
import { Narrowing } from './probes/narrowing.js';
import { PreWhitespace } from './probes/pre-whitespace.js';
import { QuotesInAttrs } from './probes/quotes-in-attrs.js';
import { RebuiltMarkup } from './probes/rebuilt-markup.js';
import { ReorderBeforeAnchor } from './probes/reorder-before-anchor.js';
import { RootList } from './probes/root-list.js';
import { RowChildAfterWhen } from './probes/row-child-after-when.js';
import { RowChildInWhen } from './probes/row-child-in-when.js';
import { RowChildProps } from './probes/row-child-props.js';
import { RowClosures } from './probes/row-closures.js';
import { EventModifiers } from './probes/event-modifiers.js';
import { RowEvents } from './probes/row-events.js';
import { Ownership } from './probes/ownership.js';
import { ElementRefs } from './probes/element-refs.js';
import { Slots } from './probes/slots.js';
import { BindAndClass } from './probes/bind-and-class.js';
import { RowSignalAttributes } from './probes/row-signal-attributes.js';
import { RowDirectives } from './probes/row-directives.js';
import { RowMethodCall } from './probes/row-method-call.js';
import { RowTextSpace } from './probes/row-text-space.js';
import { RowWhenAttribute } from './probes/row-when-attribute.js';
import { RowWhenChild } from './probes/row-when-child.js';
import { RowWhenElseEvent } from './probes/row-when-else-event.js';
import { RowWhenRepeat } from './probes/row-when-repeat.js';
import { RowConstants } from './probes/row-constants.js';
import { RowWhenSignal } from './probes/row-when-signal.js';
import { SeveralComponents } from './probes/several-components.js';
import { SignalItemBindings } from './probes/signal-item-bindings.js';
import { SignalRows } from './probes/signal-rows.js';
import { SignalsByType } from './probes/signals-by-type.js';
import { StaticSibling } from './probes/static-sibling.js';
import { TrackedBindings } from './probes/tracked-bindings.js';
import { TrackedThrows } from './probes/tracked-throws.js';
import { TextNextToElements } from './probes/text-next-to-elements.js';
import { TextPositions } from './probes/text-positions.js';
import { TopLevelBranches } from './probes/top-level-branches.js';
import { WriteInComputed, WriteInComputedLater } from './probes/write-in-computed.js';

const probes: Record<string, Component<any>> = {
  backslashEscape: BackslashEscape,
  bodyMount: BodyMount,
  branchPositions: BranchPositions,
  childHosts: ChildHosts,
  childSameId: ChildSameId,
  componentRowTemplate: ComponentRowTemplate,
  componentRowsInWhen: ComponentRowsInWhen,
  computedShownLate: ComputedShownLate,
  computedThrows: ComputedThrows,
  controlFlow: ControlFlow,
  cssCommentQuote: CssCommentQuote,
  cssNamespace: CssNamespace,
  destroyRows: DestroyRows,
  duplicateIds: DuplicateIds,
  emptyIdEvent: EmptyIdEvent,
  firstValues: FirstValues,
  attributeLeftOut: AttributeLeftOut,
  whenChain: WhenChain,
  fragments: Fragments,
  heldFirstValues: HeldFirstValues,
  helperCalls: HelperCalls,
  helperReturn: HelperReturn,
  hiddenRows: HiddenRows,
  hiddenTextBranch: HiddenTextBranch,
  hostCompound: HostCompound,
  hostContext: HostContext,
  hyphenatedTag: HyphenatedTag,
  importedFragments: ImportedFragments,
  indexChildProps: IndexChildProps,
  linkedField: LinkedField,
  literalInText: LiteralInText,
  liveProps: LiveProps,
  multiRootBranch: MultiRootBranch,
  nestedListRowRoot: NestedListRowRoot,
  nestedLists: NestedLists,
  nestedRowEvent: NestedRowEvent,
  nestedRowWhen: NestedRowWhen,
  nestedWhenElseChild: NestedWhenElseChild,
  narrowing: Narrowing,
  preWhitespace: PreWhitespace,
  quotesInAttrs: QuotesInAttrs,
  rebuiltMarkup: RebuiltMarkup,
  reorderBeforeAnchor: ReorderBeforeAnchor,
  rootList: RootList,
  rowChildAfterWhen: RowChildAfterWhen,
  rowChildInWhen: RowChildInWhen,
  rowChildProps: RowChildProps,
  rowClosures: RowClosures,
  eventModifiers: EventModifiers,
  rowEvents: RowEvents,
  ownership: Ownership,
  elementRefs: ElementRefs,
  slots: Slots,
  bindAndClass: BindAndClass,
  rowSignalAttributes: RowSignalAttributes,
  rowDirectives: RowDirectives,
  rowMethodCall: RowMethodCall,
  rowTextSpace: RowTextSpace,
  rowWhenAttribute: RowWhenAttribute,
  rowWhenChild: RowWhenChild,
  rowWhenElseEvent: RowWhenElseEvent,
  rowWhenRepeat: RowWhenRepeat,
  rowConstants: RowConstants,
  rowWhenSignal: RowWhenSignal,
  severalComponents: SeveralComponents,
  signalItemBindings: SignalItemBindings,
  signalRows: SignalRows,
  signalsByType: SignalsByType,
  staticSibling: StaticSibling,
  trackedBindings: TrackedBindings,
  trackedThrows: TrackedThrows,
  textNextToElements: TextNextToElements,
  textPositions: TextPositions,
  topLevelBranches: TopLevelBranches,
  writeInComputed: WriteInComputed,
  writeInComputedLater: WriteInComputedLater,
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
