/**
 * Shared template processing utilities
 *
 * Extracted from template-processing.ts and repeat-analysis.ts to
 * eliminate ~300 lines of near-identical conditional/whenElse/edit logic.
 */

import type { Range } from '../../types.js';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import type { ConditionalBlock, WhenElseBlock, RepeatBlock, BindingInfo, EventBinding } from './types.js';
import {
  foreignContent,
  initialValueMarkup,
  parseHtmlTemplate,
  type HtmlElement,
  type ParsedTemplate,
  type BindingInfo as ParsedBindingInfo,
} from '../../utils/html-parser/index.js';
import { applyEdits } from '../../utils/source-editor.js';
import { staticMarkup, whitespaceEdits } from '../../utils/template-text.js';
import { safeEvaluateCondition } from './template-processing.js';
import type { processItemTemplate } from './repeat-analysis.js';

// ============================================================================
// Shared types
// ============================================================================

export interface IdState {
  /** Monotonically increasing ID counter for binding element IDs (b0, b1, …) */
  idCounter: number;
  /** Counter for event binding IDs (e0, e1, …) */
  eventIdCounter: { value: number };
  /** Map from HtmlElement → assigned binding ID */
  elementIdMap: Map<HtmlElement, string>;
}

/**
 * The attribute that marks a bound element while its template is compiled: the element's
 * position in the emitted template is computed from it, and the emitted HTML carries none. It is
 * never the developer's `id`, which stays on its element and is not used to find it.
 */
export const BOUND_MARK = 'data-thane-ref';

/**
 * The comment that marks an anchor while its template is compiled: a `when()` without an else-branch sits
 * between `(` and `)`, one with both has `(` then-branch `|` else-branch `)`, and `.` is a single anchor, the
 * end of a list or the place of a child component, each with the directive's id. A text
 * binding's marker is the id alone (`<!--b3-->`, the text node after it is the binding's). The
 * emitted HTML carries the same comments without data (`<!---->`).
 */
export const anchorMark = (id: string, kind: '(' | '|' | ')' | '.'): string => `<!--${id}${kind}-->`;

/** A template without its bound-element marks. */
export const stripBoundMarks = (html: string): string => html.replace(/ data-thane-ref="[^"]*"/g, '');

/** A template without its compile-time marks: the HTML that is emitted, which holds no id. */
export const stripMarks = (html: string): string => stripBoundMarks(html).replace(/<!--[ib]\d+[(|).]?-->/g, '<!---->');

export interface TemplateEdit {
  start: number;
  end: number;
  replacement: string;
}

/** Result of processing a directive sub-template: a branch of a `when()` */
export interface SubTemplateResult {
  processedContent: string;
  bindings: BindingInfo[];
  conditionals: ConditionalBlock[];
  whenElseBlocks: WhenElseBlock[];
  repeatBlocks: RepeatBlock[];
  eventBindings: EventBinding[];
  nextId: number;
}

/** Processes a directive's template, which stands in the content of `element`; `parentId` is the directive's (or branch's) id */
export type SubTemplateProcessor = (template: string, parentId: string, element: HtmlElement) => SubTemplateResult;

// ============================================================================
// Directive nesting helpers
// ============================================================================

/**
 * True when [start, end) sits strictly inside one of the given ranges.
 *
 * A directive expression nested inside another directive's range is owned by
 * that directive's recursive sub-template processing. Collecting it at the
 * outer level as well would emit overlapping template edits that corrupt the
 * HTML adjacent to the outer directive.
 */
export const isNestedInsideAny = (start: number, end: number, ranges: Range[]): boolean => {
  for (const r of ranges) {
    if (start > r.start && end < r.end) return true;
  }
  return false;
};

/** Source ranges of every repeat() and when() expression in a parsed template. */
export const collectDirectiveRanges = (parsed: ParsedTemplate): { repeat: Range[]; whenElse: Range[] } => {
  const repeat: Range[] = [];
  const whenElse: Range[] = [];
  for (const binding of parsed.bindings) {
    if (binding.type === 'repeat') {
      repeat.push({ start: binding.expressionStart, end: binding.expressionEnd });
    } else if (binding.type === 'whenElse') {
      whenElse.push({ start: binding.expressionStart, end: binding.expressionEnd });
    }
  }
  return { repeat, whenElse };
};

// ============================================================================
// Rewritten expressions
// ============================================================================

/**
 * A directive's expression as a row rewrites it (createRowRefRewriter in repeat-analysis.ts): the signals it
 * reads now that it did not name before, and the names it no longer holds
 */
export interface RewrittenExpression {
  expression: string;
  extraSignals: string[];
  replaced: string[];
}

/** The signals of a directive whose expression was rewritten: the ones it named, less the names that are gone, and the new ones */
export const rewrittenSignals = (named: string[], rewritten: RewrittenExpression | undefined): string[] => [
  ...new Set([
    ...named.filter((name) => name !== '' && !rewritten?.replaced.includes(name)),
    ...(rewritten?.extraSignals ?? []),
  ]),
];

// ============================================================================
// collectWhenElseBlocks
// ============================================================================

/**
 * Shared processing of the conditionals, `when(condition, then, otherwise?)`: each one's templates are processed
 * as sub-templates, so they hold conditionals and lists of their own, events and child components. One with an
 * else-branch is a WhenElseBlock, bound over three anchors; one without (or with an empty one) is a
 * ConditionalBlock, bound over two anchors, by one binding.
 */
export const collectWhenElseBlocks = (
  parsed: ParsedTemplate,
  signalInitializers: Map<string, string | number | boolean>,
  state: IdState,
  processSubTemplate: SubTemplateProcessor,
  rewriteExpression?: (expr: string) => RewrittenExpression,
): { whenElseBlocks: WhenElseBlock[]; conditionals: ConditionalBlock[] } => {
  const whenElseBlocks: WhenElseBlock[] = [];
  const conditionals: ConditionalBlock[] = [];

  for (const binding of parsed.bindings) {
    if (binding.type !== 'whenElse') continue;
    // A branch may be empty (html``): it shows nothing
    if (!binding.jsExpression || binding.thenTemplate === undefined || binding.elseTemplate === undefined) continue;

    const rewritten = rewriteExpression?.(binding.jsExpression);
    const jsExpression = rewritten ? rewritten.expression : binding.jsExpression;
    const signalNames = rewrittenSignals(binding.signalNames || [binding.signalName], rewritten);
    // Without an else-branch: a conditional of the then-branch alone
    if (binding.elseTemplate.trim() === '') {
      const id = `b${state.idCounter++}`;
      const processed = processSubTemplate(binding.thenTemplate, id, binding.element);
      state.idCounter = processed.nextId;
      conditionals.push({
        id,
        signalName: signalNames[0] ?? '',
        signalNames,
        jsExpression,
        initialValue: safeEvaluateCondition(jsExpression, signalNames, signalInitializers),
        templateContent: processed.processedContent,
        foreign: foreignContent(binding.element),
        startIndex: binding.expressionStart,
        endIndex: binding.expressionEnd,
        nestedBindings: processed.bindings,
        nestedConditionals: processed.conditionals,
        nestedWhenElse: processed.whenElseBlocks,
        nestedRepeats: processed.repeatBlocks,
        nestedEventBindings: processed.eventBindings,
      });
      continue;
    }
    // The branches' ids are the compiler's; a branch's root keeps any id of its own
    const thenId = `b${state.idCounter++}`;
    const elseId = `b${state.idCounter++}`;
    const initialValue = safeEvaluateCondition(jsExpression, signalNames, signalInitializers);

    const thenProcessed = processSubTemplate(binding.thenTemplate, thenId, binding.element);
    state.idCounter = thenProcessed.nextId;
    const elseProcessed = processSubTemplate(binding.elseTemplate, elseId, binding.element);
    state.idCounter = elseProcessed.nextId;

    whenElseBlocks.push({
      thenId,
      elseId,
      signalName: signalNames[0] || '',
      signalNames,
      jsExpression,
      initialValue,
      thenTemplate: thenProcessed.processedContent,
      elseTemplate: elseProcessed.processedContent,
      foreign: foreignContent(binding.element),
      startIndex: binding.expressionStart,
      endIndex: binding.expressionEnd,
      thenBindings: thenProcessed.bindings,
      elseBindings: elseProcessed.bindings,
      thenRepeats: thenProcessed.repeatBlocks,
      elseRepeats: elseProcessed.repeatBlocks,
      thenEventBindings: thenProcessed.eventBindings,
      elseEventBindings: elseProcessed.eventBindings,
      thenConditionals: thenProcessed.conditionals,
      elseConditionals: elseProcessed.conditionals,
      thenWhenElse: thenProcessed.whenElseBlocks,
      elseWhenElse: elseProcessed.whenElseBlocks,
    });
  }

  return { whenElseBlocks, conditionals };
};

// ============================================================================
// toRepeatBlock
// ============================================================================

/** Whether an element's text is shown as it is laid out in the file: it is a `<pre>`, or in one */
export const isPreformatted = (element: HtmlElement | null | undefined): boolean => {
  for (let at = element; at; at = at.parent) if (at.tagName.toLowerCase() === 'pre') return true;
  return false;
};

const _componentRowRe = /^\s*([A-Za-z_$][\w$]*)\((.*)\)\s*$/s;

/**
 * A row that is a component call (`(item) => Card({ item })`): the component and its props as
 * written. Read from the row template before processing, which treats every `${…}` in it as row
 * markup.
 */
export const componentRowOf = (rowTemplate: string): RepeatBlock['componentRow'] => {
  const match = _componentRowRe.exec(rowTemplate.trim());
  return match ? { componentName: match[1]!, propsExpression: match[2]?.trim() || '{}' } : undefined;
};

/**
 * A repeat()'s empty template, its `empty` option, collapsed. It is inserted as one static element while the
 * list is empty, so anything else is a build error (THANE011): more than one root, or text outside an element
 * (only the first element was shown, and text alone threw when the list emptied), or a `${…}`, which would be
 * shown as written.
 */
const emptyTemplateOf = (binding: ParsedBindingInfo): string | undefined => {
  if (!binding.emptyTemplate) return undefined;
  const written = binding.emptyTemplate;
  const template = isPreformatted(binding.element) ? written : applyEdits(written, whitespaceEdits(written, 'trim'));
  if (/(^|[^\\])\$\{/.test(template)) {
    throw new TemplateError(
      ErrorCode.REPEAT_EMPTY_TEMPLATE_SHAPE,
      `\`repeat()\`'s \`empty\` template, \`${snippet(template)}\`, has a \`\${…}\`, and it is static: the expression would be shown as written.`,
      'Show it with a `when()` beside the list: `${when(items().length === 0, html`<p>…</p>`)}`.',
    );
  }
  const { roots } = parseHtmlTemplate(template, { within: binding.element });
  const root = roots[0];
  const end = root ? (root.isSelfClosing || root.closeTagEnd === 0 ? root.openTagEnd : root.closeTagEnd) : 0;
  if (roots.length !== 1 || template.slice(0, root!.tagStart).trim() || template.slice(end).trim()) {
    throw new TemplateError(
      ErrorCode.REPEAT_EMPTY_TEMPLATE_SHAPE,
      `\`repeat()\`'s \`empty\` template, \`${snippet(template)}\`, is not one element.`,
      'Wrap its content in one element: `empty: html`<li class="empty">No items</li>``.',
    );
  }
  return staticMarkup(template);
};

/**
 * The RepeatBlock for a parsed repeat() binding whose row template has been processed. The
 * caller allocates the id, processes the row template and passes the (possibly rewritten) items
 * expression and its signal names.
 */
export const toRepeatBlock = (
  binding: ParsedBindingInfo,
  id: string,
  processed: ReturnType<typeof processItemTemplate>,
  itemsExpression: string,
  signalNames: string[],
): RepeatBlock => ({
  id,
  signalName: signalNames[0] || '',
  signalNames,
  itemsExpression,
  itemVar: binding.itemVar!,
  indexVar: binding.indexVar,
  itemTemplate: processed.processedContent,
  foreign: foreignContent(binding.element),
  componentRow: componentRowOf(binding.itemTemplate!),
  emptyTemplate: emptyTemplateOf(binding),
  trackByFn: binding.trackByFn,
  startIndex: binding.expressionStart,
  endIndex: binding.expressionEnd,
  itemBindings: processed.bindings,
  itemEvents: processed.events,
  signalBindings: processed.signalBindings,
  nestedConditionals: processed.nestedConditionals,
  nestedWhenElse: processed.nestedWhenElse,
  nestedRepeats: processed.nestedRepeats,
  rowSignalVars: processed.rowSignalVars,
});

// ============================================================================
// buildRangeOverlapChecker
// ============================================================================

/**
 * Build a fast predicate for checking whether a position falls inside any of
 * the given structural ranges (conditionals, whenElse, repeats).
 */
export const buildRangeOverlapChecker = (ranges: Range[]): ((start: number) => boolean) => {
  return (start: number) => {
    for (const r of ranges) {
      if (start >= r.start && start < r.end) return true;
    }
    return false;
  };
};

// ============================================================================
// applyTemplateEdits
// ============================================================================

/**
 * Build the standard edit list for conditional/whenElse/repeat replacements
 * and apply them to the source template. Edits are applied in reverse order
 * to preserve positions.
 */
export const applyTemplateEdits = (source: string, edits: TemplateEdit[]): string => {
  edits.sort((a, b) => b.start - a.start);
  let result = source;
  for (const edit of edits) {
    result = result.substring(0, edit.start) + edit.replacement + result.substring(edit.end);
  }
  return result;
};

/**
 * Build standard edits from conditionals: the content between the directive's two anchors,
 * pre-rendered when the condition is true at compile time, otherwise nothing between them. A
 * condition that could not be resolved at compile time (initialValue undefined) is deferred: the
 * runtime evaluates it at mount and shows the content if needed.
 */
export const buildConditionalEdits = (conditionals: ConditionalBlock[]): TemplateEdit[] => {
  return conditionals.map((cond) => ({
    start: cond.startIndex,
    end: cond.endIndex,
    replacement:
      anchorMark(cond.id, '(') + (cond.initialValue === true ? cond.templateContent : '') + anchorMark(cond.id, ')'),
  }));
};

/**
 * Build standard edits from whenElse blocks: three anchors, the then-branch between the first two
 * and the else-branch between the last two, the branch the compile-time value selects pre-rendered.
 * An unresolved condition (initialValue undefined) pre-renders neither; the runtime decides at mount.
 */
export const buildWhenElseEdits = (whenElseBlocks: WhenElseBlock[]): TemplateEdit[] => {
  return whenElseBlocks.map((we) => ({
    start: we.startIndex,
    end: we.endIndex,
    replacement:
      anchorMark(we.thenId, '(') +
      (we.initialValue === true ? we.thenTemplate : '') +
      anchorMark(we.thenId, '|') +
      (we.initialValue === false ? we.elseTemplate : '') +
      anchorMark(we.thenId, ')'),
  }));
};

/**
 * The attributes of each element that its bindings write as a DOM property (checked, disabled, value, …), for
 * `staticMarkup` to leave out: the property is set when the element is bound. `class` stays: an empty class
 * attribute is harmless and lets the first write be skipped when the value is empty. A `class:name` toggle is not
 * an attribute at all, and goes too.
 */
export const writtenAsProperties = (
  bindings: readonly {
    id?: string;
    elementId?: string;
    property?: string | undefined;
    domProperty?: string | undefined;
  }[],
): ((attributes: ReadonlyMap<string, string>) => ReadonlySet<string> | undefined) => {
  const byMark = new Map<string, Set<string>>();
  for (const { id, elementId, property, domProperty } of bindings) {
    const toggle = !!property?.startsWith('class:');
    if (!property || (!toggle && (!domProperty || domProperty === 'className'))) continue;
    const mark = `"${id ?? elementId}"`;
    byMark.set(mark, (byMark.get(mark) ?? new Set()).add(property));
  }
  return (attributes) => byMark.get(attributes.get(BOUND_MARK) ?? '');
};

/** Build edits that mark each bound element outside the directive ranges with its binding id (BOUND_MARK). */
export const buildBoundMarkEdits = (elementIdMap: Map<HtmlElement, string>, allRanges: Range[]): TemplateEdit[] => {
  const isInsideRange = buildRangeOverlapChecker(allRanges);
  const edits: TemplateEdit[] = [];

  for (const [element, id] of elementIdMap) {
    if (isInsideRange(element.tagStart)) continue;

    edits.push({
      start: element.tagNameEnd,
      end: element.tagNameEnd,
      replacement: ` ${BOUND_MARK}="${id}"`,
    });
  }

  return edits;
};

/**
 * Build edits to replace ${signal()} expressions with their initial values.
 * Also handles expression text bindings like ${count() + 1}.
 */
export const buildSignalReplacementEdits = (
  signalInitializers: Map<string, string | number | boolean>,
  allRanges: Range[],
  textBindingSpans?: Map<number, { spanId: string; exprEnd: number; signalName: string }>,
  expressionBindingSpans?: Map<number, { spanId: string; exprEnd: number }>,
  inlineExpressionReplacements?: Map<number, { exprEnd: number; replacement: string }>,
): TemplateEdit[] => {
  const isInsideRange = buildRangeOverlapChecker(allRanges);
  const edits: TemplateEdit[] = [];

  // Track positions already handled by expression bindings
  const expressionPositions = new Set<number>();

  if (inlineExpressionReplacements) {
    for (const [exprStart, { exprEnd, replacement }] of inlineExpressionReplacements) {
      if (isInsideRange(exprStart)) continue;
      expressionPositions.add(exprStart);
      edits.push({
        start: exprStart,
        end: exprEnd,
        replacement,
      });
    }
  }

  // ── Expression text bindings (e.g. ${count() + 1}) ──
  // Use comment marker: <!--bN--> with a space placeholder for the text node
  // An empty comment <!----> follows to prevent merging with subsequent static text
  if (expressionBindingSpans) {
    for (const [exprStart, { spanId, exprEnd }] of expressionBindingSpans) {
      if (isInsideRange(exprStart)) continue;
      expressionPositions.add(exprStart);

      edits.push({
        start: exprStart,
        end: exprEnd,
        // Comment marker + space placeholder + boundary comment
        replacement: `<!--${spanId}--> <!---->`,
      });
    }
  }

  // ── Bare signal replacements (e.g. ${count()}) — AST-driven, no regex ──
  if (textBindingSpans) {
    for (const [exprStart, { spanId, exprEnd, signalName }] of textBindingSpans) {
      if (isInsideRange(exprStart)) continue;
      if (expressionPositions.has(exprStart)) continue;

      const value = signalInitializers.get(signalName);
      const valueStr = value !== undefined ? initialValueMarkup(value) : '';

      edits.push({
        start: exprStart,
        end: exprEnd,
        // Comment marker + initial value + boundary comment to prevent text merging. A text node has to be
        // there for the binding to write, so an empty value, or none, is one space
        replacement: `<!--${spanId}-->${valueStr || ' '}<!---->`,
      });
    }
  }

  return edits;
};
