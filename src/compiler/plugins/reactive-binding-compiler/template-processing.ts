/**
 * Template processing for reactive binding compiler
 *
 * Handles processing of HTML templates with conditionals, including
 * evaluation of conditional expressions, element HTML processing,
 * and sub-template nesting.
 */

import * as ts from 'typescript/ast';
import type { ConditionalBlock, WhenElseBlock, RepeatBlock, BindingInfo, EventBinding } from './types.js';
import { processItemTemplate } from './repeat-analysis.js';
import { logger, PLUGIN_NAME } from '../../utils/index.js';
import {
  parseHtmlTemplate,
  attributeDomProperty,
  initialValueMarkup,
  type BindingDetectionOptions,
  type HtmlElement,
  type ParsedTemplate,
  type BindingInfo as ParsedBindingInfo,
} from '../../utils/html-parser/index.js';
import {
  collectWhenElseBlocks,
  collectDirectiveRanges,
  isNestedInsideAny,
  buildConditionalEdits,
  buildWhenElseEdits,
  buildSignalReplacementEdits,
  buildBoundMarkEdits,
  anchorMark,
  isPreformatted,
  writtenAsProperties,
  applyTemplateEdits,
  toRepeatBlock,
  type IdState,
  type SubTemplateProcessor,
  type TemplateEdit,
} from './template-utils.js';
import { staticMarkup, whitespaceEdits } from '../../utils/template-text.js';
import { parse } from '../../typescript.js';

/** `domProperty` for an attribute binding when a cheaper DOM property write applies (see attributeDomProperty). */
const domPropertyFor = (binding: ParsedBindingInfo): { domProperty?: string | undefined } => {
  const domProperty =
    binding.type === 'attr' && binding.property ? attributeDomProperty(binding.property, binding.element) : undefined;
  return domProperty ? { domProperty } : {};
};

const NAME = PLUGIN_NAME.REACTIVE;

// ============================================================================
// Conditions read at build time
// ============================================================================

/** What a condition's value is when the compiler does not work it out: the branch is chosen as the component mounts */
const UNKNOWN = Symbol('unknown');

/** A value a condition can have at build time */
type Known = string | number | boolean | null | undefined;

/**
 * The value of an expression made of constants, signals' first values and operators on them, or UNKNOWN. It is
 * read from the syntax tree, one operator at a time, so nothing of the project runs in the build: a call that
 * is not a signal's read, a property, any other name and a template with a `${…}` are not worked out.
 */
const valueOf = (node: ts.Expression, signals: ReadonlyMap<string, Known>): Known | typeof UNKNOWN => {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  ) {
    return valueOf(node.expression, signals);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isIdentifier(node)) {
    if (node.text === 'undefined') return undefined;
    return node.text === 'NaN' ? NaN : node.text === 'Infinity' ? Infinity : UNKNOWN;
  }
  // A signal's read, `open()`: its first value
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    return node.arguments.length === 0 && ts.isIdentifier(callee) && signals.has(callee.text)
      ? signals.get(callee.text)
      : UNKNOWN;
  }
  if (ts.isTypeOfExpression(node)) {
    const operand = valueOf(node.expression, signals);
    return operand === UNKNOWN ? UNKNOWN : typeof operand;
  }
  if (ts.isPrefixUnaryExpression(node)) {
    const operand = valueOf(node.operand, signals);
    if (operand === UNKNOWN) return UNKNOWN;
    if (node.operator === ts.SyntaxKind.ExclamationToken) return !operand;
    // JavaScript's own operators, whatever the two values are: the casts are for the type check alone
    if (node.operator === ts.SyntaxKind.MinusToken) return -(operand as number);
    return node.operator === ts.SyntaxKind.PlusToken ? +(operand as number) : UNKNOWN;
  }
  if (ts.isConditionalExpression(node)) {
    const condition = valueOf(node.condition, signals);
    return condition === UNKNOWN ? UNKNOWN : valueOf(condition ? node.whenTrue : node.whenFalse, signals);
  }
  if (!ts.isBinaryExpression(node)) return UNKNOWN;

  const left = valueOf(node.left, signals);
  if (left === UNKNOWN) return UNKNOWN;
  const operator = node.operatorToken.kind;
  // The three that do not always read their right side
  if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return left ? valueOf(node.right, signals) : left;
  if (operator === ts.SyntaxKind.BarBarToken) return left ? left : valueOf(node.right, signals);
  if (operator === ts.SyntaxKind.QuestionQuestionToken) return left ?? valueOf(node.right, signals);
  const right = valueOf(node.right, signals);
  if (right === UNKNOWN) return UNKNOWN;
  const a = left as number;
  const b = right as number;
  switch (operator) {
    case ts.SyntaxKind.EqualsEqualsEqualsToken:
      return left === right;
    case ts.SyntaxKind.ExclamationEqualsEqualsToken:
      return left !== right;
    case ts.SyntaxKind.EqualsEqualsToken:
      return left == right;
    case ts.SyntaxKind.ExclamationEqualsToken:
      return left != right;
    case ts.SyntaxKind.LessThanToken:
      return a < b;
    case ts.SyntaxKind.LessThanEqualsToken:
      return a <= b;
    case ts.SyntaxKind.GreaterThanToken:
      return a > b;
    case ts.SyntaxKind.GreaterThanEqualsToken:
      return a >= b;
    case ts.SyntaxKind.PlusToken:
      return a + b;
    case ts.SyntaxKind.MinusToken:
      return a - b;
    case ts.SyntaxKind.AsteriskToken:
      return a * b;
    case ts.SyntaxKind.SlashToken:
      return a / b;
    case ts.SyntaxKind.PercentToken:
      return a % b;
    default:
      return UNKNOWN;
  }
};

/**
 * What a `when()` condition is as the component first shows, when the compiler can tell: its branch is then
 * written into the template, and the page shows it without a step of its own.
 *
 * The condition is read as it is written (valueOf): constants, the first values of the signals it reads, and
 * the operators `!`, `&&`, `||`, `??`, the comparisons, arithmetic, `typeof` and `? :`. It is not run.
 *
 * @param jsExpression - The condition as written, e.g. "!loading()" or "a() && b()"
 * @param signalNames - The signals the condition reads
 * @param signalInitializers - Signal name → first value
 * @returns The condition's truth, or undefined when it is not known at build time
 */
export const safeEvaluateCondition = (
  jsExpression: string,
  signalNames: string[],
  signalInitializers: Map<string, string | number | boolean>,
): boolean | undefined => {
  const signals = new Map<string, Known>();
  for (const name of signalNames) {
    if (!signalInitializers.has(name)) return undefined;
    signals.set(name, signalInitializers.get(name));
  }
  const parsed = parse('condition.ts', `(${jsExpression});`);
  const statement = parsed.statements[0];
  if (parsed.statements.length !== 1 || !statement || !ts.isExpressionStatement(statement)) return undefined;
  const value = valueOf(statement.expression, signals);
  return value === UNKNOWN ? undefined : Boolean(value);
};

const isInsideRepeatRange = (start: number, end: number, repeatBlocks: RepeatBlock[]): boolean => {
  return repeatBlocks.some((rep) => start >= rep.startIndex && end <= rep.endIndex);
};

interface ProcessedTemplate {
  processedContent: string;
  bindings: BindingInfo[];
  conditionals: ConditionalBlock[];
  whenElseBlocks: WhenElseBlock[];
  repeatBlocks: RepeatBlock[];
  eventBindings: EventBinding[];
  nextId: number;
}

/**
 * Show a template's parse diagnostics to the developer: an error as a warning, a warning as info.
 * Every template string is reported where it is parsed first: the component template, a when()
 * branch and a row template.
 */
export const reportParseDiagnostics = (parsed: ParsedTemplate): void => {
  for (const diag of parsed.diagnostics) {
    const message = `Template parse ${diag.severity}: ${diag.message} (at position ${diag.position})`;
    if (diag.severity === 'error') logger.warn(NAME, message);
    else logger.info(NAME, message);
  }
};

/**
 * Process a template: the component template (`parentId` null) or a branch of a when() (`parentId` its
 * id), whose bindings are owned by that directive's initializer.
 */
const processTemplate = (
  templateContent: string,
  signalInitializers: Map<string, string | number | boolean>,
  startingId: number,
  parentId: string | null,
  options: BindingDetectionOptions | undefined,
  eventIdCounter: { value: number },
): ProcessedTemplate => {
  const parsed = parseHtmlTemplate(templateContent, options);
  reportParseDiagnostics(parsed);

  const bindings: BindingInfo[] = [];
  const repeatBlocks: RepeatBlock[] = [];
  const eventBindings: EventBinding[] = [];
  const elementIdMap = new Map<HtmlElement, string>();
  // Share the caller's event id counter so ids stay unique across nesting levels
  const state: IdState = { idCounter: startingId, eventIdCounter, elementIdMap };
  const scope =
    parentId === null ? { isInsideConditional: false } : { isInsideConditional: true, conditionalId: parentId };

  const processSubTemplate: SubTemplateProcessor = (template, id, element) =>
    processTemplate(
      template,
      signalInitializers,
      state.idCounter,
      id,
      { ...options, within: element },
      state.eventIdCounter,
    );

  // ── Directive ownership: a when() or repeat() nested inside a list's row or another when()'s
  //    branch belongs to that directive's recursive processing ──
  const ranges = collectDirectiveRanges(parsed);
  const isOwnedByNestedProcessing = (start: number, end: number): boolean =>
    isNestedInsideAny(start, end, ranges.repeat) || isNestedInsideAny(start, end, ranges.whenElse);

  // ── Conditionals: each branch is processed as a sub-template, and its bindings are owned by the
  //    conditional's initializer ──
  const filteredForWhenElse = {
    ...parsed,
    bindings: parsed.bindings.filter(
      (b) => b.type !== 'whenElse' || !isOwnedByNestedProcessing(b.expressionStart, b.expressionEnd),
    ),
  };
  const branches = collectWhenElseBlocks(filteredForWhenElse, signalInitializers, state, processSubTemplate);
  const whenElseBlocks = branches.whenElseBlocks;
  const conditionals = branches.conditionals;

  // ── Repeats ──
  for (const binding of parsed.bindings) {
    if (binding.type !== 'repeat') continue;
    if (!binding.itemsExpression || !binding.itemVar || !binding.itemTemplate) continue;
    if (isOwnedByNestedProcessing(binding.expressionStart, binding.expressionEnd)) continue;

    const signalNames = binding.signalNames || [binding.signalName];
    const repeatId = `b${state.idCounter++}`;
    const itemTemplateProcessed = processItemTemplate(
      binding.itemTemplate,
      binding.itemVar,
      binding.indexVar,
      signalInitializers,
      state.idCounter,
      binding.element,
    );
    state.idCounter = itemTemplateProcessed.nextId;
    repeatBlocks.push(toRepeatBlock(binding, repeatId, itemTemplateProcessed, binding.itemsExpression, signalNames));
  }

  // ── Remaining bindings: text, attributes, styles, events and refs ──
  const textBindingSpans = new Map<number, { spanId: string; exprEnd: number; signalName: string }>();
  /** Expression text bindings that need special handling (full ${expr} replacement) */
  const expressionBindingSpans = new Map<number, { spanId: string; exprEnd: number }>();
  /** Non-text expression bindings (${...} in attr/style) that must be neutralized in static template HTML */
  const inlineExpressionReplacements = new Map<number, { exprEnd: number; replacement: string }>();
  // An event attribute's listener, or an element ref (`<input ${input}>`), which assigns the element to the ref
  const pushEvent = (binding: ParsedBindingInfo, elementId: string): void => {
    eventBindings.push({
      id: `e${state.eventIdCounter.value++}`,
      eventName: binding.eventName ?? '',
      modifiers: binding.eventModifiers || [],
      handlerExpression: binding.handlerExpression!,
      elementId,
      startIndex: binding.expressionStart,
      endIndex: binding.expressionEnd,
      ...(binding.type === 'ref' ? { ref: true } : {}),
    });
  };
  const componentEvents: ParsedBindingInfo[] = [];
  for (const binding of parsed.bindings) {
    if (binding.type === 'whenElse' || binding.type === 'repeat') continue;
    // The component template binds its events after every other binding (id allocation order)
    if ((binding.type === 'event' || binding.type === 'ref') && parentId === null) {
      componentEvents.push(binding);
      continue;
    }

    if (binding.type === 'text') {
      // Text bindings use comment markers — assign a dedicated ID
      const spanId = `b${state.idCounter++}`;
      textBindingSpans.set(binding.expressionStart, {
        spanId,
        exprEnd: binding.expressionEnd,
        signalName: binding.signalName,
      });

      // Expression text binding (e.g. ${count() + 1} or ${product.title}) vs bare signal (e.g. ${count()})
      const isExpressionBinding = binding.jsExpression !== undefined;
      if (isExpressionBinding) {
        expressionBindingSpans.set(binding.expressionStart, {
          spanId,
          exprEnd: binding.expressionEnd,
        });
      }

      bindings.push(
        isExpressionBinding
          ? {
              id: spanId,
              signalNames: binding.signalNames || [],
              expression: binding.jsExpression!,
              type: 'text' as const,
              ...scope,
            }
          : {
              id: spanId,
              signalName: binding.signalName,
              type: 'text' as const,
              ...scope,
            },
      );
      continue;
    }

    // A bound element is marked with a binding id of its own; a developer's id is left alone
    if (!elementIdMap.has(binding.element)) elementIdMap.set(binding.element, `b${state.idCounter++}`);
    const elementId = elementIdMap.get(binding.element)!;

    if (binding.type === 'event' || binding.type === 'ref') {
      if (binding.handlerExpression && (binding.eventName || binding.type === 'ref')) pushEvent(binding, elementId);
      continue;
    }

    if (binding.type !== 'style' && binding.type !== 'attr') {
      continue;
    }
    const isExpressionBinding = binding.jsExpression !== undefined;
    // Check if the expression is a bare (unquoted) attribute value: attr=${...}
    // In that case the replacement must be quoted to prevent the browser's HTML parser
    // from swallowing the next attribute as this attribute's value.
    const isUnquotedAttrValue = binding.expressionStart > 0 && templateContent[binding.expressionStart - 1] === '=';
    if (isExpressionBinding) {
      inlineExpressionReplacements.set(binding.expressionStart, {
        exprEnd: binding.expressionEnd,
        replacement: isUnquotedAttrValue ? '""' : '',
      });
    } else {
      const initialValue = signalInitializers.get(binding.signalName);
      const raw = (initialValue !== undefined && initialValueMarkup(initialValue, true)) || '';
      inlineExpressionReplacements.set(binding.expressionStart, {
        exprEnd: binding.expressionEnd,
        replacement: isUnquotedAttrValue ? `"${raw}"` : raw,
      });
    }
    bindings.push(
      isExpressionBinding
        ? {
            id: elementId,
            signalNames: binding.signalNames || [],
            expression: binding.jsExpression!,
            type: binding.type,
            ...(binding.property ? { property: binding.property } : {}),
            ...domPropertyFor(binding),
            ...scope,
          }
        : {
            id: elementId,
            signalName: binding.signalName,
            type: binding.type,
            ...(binding.property ? { property: binding.property } : {}),
            ...domPropertyFor(binding),
            ...scope,
          },
    );
  }
  for (const binding of componentEvents) {
    if (!binding.handlerExpression || (!binding.eventName && binding.type !== 'ref')) continue;
    if (!elementIdMap.has(binding.element)) {
      elementIdMap.set(binding.element, `b${state.idCounter++}`);
    }
    pushEvent(binding, elementIdMap.get(binding.element)!);
  }

  const rootConditionals = conditionals.filter((c) => !isInsideRepeatRange(c.startIndex, c.endIndex, repeatBlocks));
  const rootWhenElseBlocks = whenElseBlocks.filter((w) => !isInsideRepeatRange(w.startIndex, w.endIndex, repeatBlocks));

  // ── Build edits and apply ──
  const allRanges = [
    ...rootConditionals.map((c) => ({ start: c.startIndex, end: c.endIndex })),
    ...rootWhenElseBlocks.map((w) => ({ start: w.startIndex, end: w.endIndex })),
    ...repeatBlocks.map((r) => ({ start: r.startIndex, end: r.endIndex })),
  ];
  const edits: TemplateEdit[] = [
    ...buildConditionalEdits(rootConditionals),
    ...buildWhenElseEdits(rootWhenElseBlocks),
    // A list's rows go before its anchor comment
    ...repeatBlocks.map((rep) => ({ start: rep.startIndex, end: rep.endIndex, replacement: anchorMark(rep.id, '.') })),
    ...buildSignalReplacementEdits(
      signalInitializers,
      allRanges,
      textBindingSpans,
      expressionBindingSpans,
      inlineExpressionReplacements,
    ),
    ...buildBoundMarkEdits(elementIdMap, allRanges),
    // A branch stands in a line of the template around it
    ...(isPreformatted(options?.within) ? [] : whitespaceEdits(templateContent, parentId === null ? 'trim' : 'layout')),
  ];

  // Strip @event attributes from processed HTML (they'll be bound via addEventListener at runtime)
  for (const evt of eventBindings) {
    edits.push({ start: evt.startIndex, end: evt.endIndex, replacement: '' });
  }

  return {
    processedContent: staticMarkup(applyTemplateEdits(templateContent, edits), writtenAsProperties(bindings)),
    bindings,
    conditionals,
    whenElseBlocks,
    repeatBlocks,
    eventBindings,
    nextId: state.idCounter,
  };
};

/**
 * Process the main HTML template with all conditional directives
 */
export const processHtmlTemplateWithConditionals = (
  templateContent: string,
  signalInitializers: Map<string, string | number | boolean>,
  startingId: number,
  within?: HtmlElement,
): ProcessedTemplate =>
  processTemplate(
    templateContent,
    signalInitializers,
    startingId,
    null,
    { detectNonSignalBindings: true, within },
    { value: 0 },
  );

/** Process a branch of a when(), with the conditionals and lists it holds */
export const processSubTemplateWithNesting = (
  templateContent: string,
  signalInitializers: Map<string, string | number | boolean>,
  startingId: number,
  parentId: string,
  options?: BindingDetectionOptions,
  eventIdCounter?: { value: number },
): ProcessedTemplate =>
  processTemplate(templateContent, signalInitializers, startingId, parentId, options, eventIdCounter ?? { value: 0 });
