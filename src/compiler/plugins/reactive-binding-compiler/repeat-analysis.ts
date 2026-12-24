/**
 * The rows of a `repeat()`: what a row's template binds, and the template as each row clones it. A row writes the
 * values that read its item itself; what it nests reads the item through signals of the row.
 */

import type { FirstValues, ItemBinding, RepeatBlock, SimpleBinding, StaticTemplateInfo } from './types.js';
import { ErrorCode, REPORT_IT, TemplateError, snippet } from '../../errors.js';
import { domPropertyFor, processDirectives, signalsFollowed } from './template-processing.js';
import {
  parseHtmlTemplate,
  walkElements,
  attributeDomProperty,
  attributesInOrder,
  valueLiteral,
  foreignContent,
  foreignElement,
  findTemplateExpressions,
  stripTemplateExpressions,
  extractSignalsFromExpression,
  TRACKED,
  type BindingInfo as ParsedBindingInfo,
  type HtmlElement,
  type ParsedTemplate,
} from '../../utils/html-parser/index.js';
import { applyEdits, expressionReferencesIdentifier, replaceReferences } from '../../utils/index.js';
import {
  BOUND_MARK,
  createBoundElements,
  isPreformatted,
  nextId,
  replaceBinding,
  reportParseDiagnostics,
  writtenAsProperties,
  type Ids,
} from './template-utils.js';
import { staticMarkup, whitespaceEdits } from '../../utils/template-text.js';

/**
 * Inside a row, nested directives (when/whenElse/repeat) cannot close over the row factory's
 * `item` and index parameters: their conditions and templates are compiled as sub-templates
 * whose bindings are driven by signals. So the row factory declares one signal per referenced
 * variable, `<itemVar>$` and `<indexVar>$`, and every reference inside a nested directive is
 * rewritten to read it (`row.name` → `row$().name`). The row's update writes the signals, and
 * the existing signal machinery re-evaluates conditions, branch bindings and nested lists.
 *
 * A call of the item variable without arguments (`row()`, the Signal<Signal<T>[]> pattern) reads the
 * value of an item that is a signal. It is rewritten to read a third signal of the row, `<itemVar>$v`,
 * which holds that value (`row().name` → `row$v().name`): the row's update writes it from the item, and
 * so follows the item the row has now (see rowUpdate in codegen.ts), while what the row nests subscribes
 * to a signal that lives as long as the row does. Every other reference is the item itself, as above:
 * a write (`row(next)` → `row$()(next)`), the item passed on (`{ item: row }`).
 *
 * A name in `shadowed` (the parameters of a nested list's rows) is the inner row's own inside that
 * list's template, and is left alone.
 */
/**
 * An expression's references to a row's item `itemVar`, rewritten to read the row's signals, and the
 * signals read: `<itemVar>$v` for a read of an item that is a signal (`row()`), `<itemVar>$` for the item
 * itself. None when the expression does not name the item.
 */
export const itemRowSignals = (expr: string, itemVar: string): { expression: string; signals: string[] } => {
  const item = `${itemVar}$()`;
  const value = `${itemVar}$v()`;
  const expression = replaceReferences(expr, itemVar, item, value);
  if (expression === expr) return { expression, signals: [] };
  // Which of the two the expression has: each shows as a difference from the rewrite without it
  return {
    expression,
    signals: [
      ...(expression !== replaceReferences(expr, itemVar, item) ? [`${itemVar}$v`] : []),
      ...(expression !== replaceReferences(expr, itemVar, itemVar, value) ? [`${itemVar}$`] : []),
    ],
  };
};

/** An expression as it reads a row through the row's signals, and which of them it reads. A shadowed name stays. */
export interface ThroughRow {
  expression: string;
  signals: string[];
}

export const throughRow = (
  expr: string,
  itemVar: string,
  indexVar: string | undefined,
  shadowed: ReadonlySet<string | undefined> = new Set(),
): ThroughRow => {
  const { expression, signals } = shadowed.has(itemVar)
    ? { expression: expr, signals: [] }
    : itemRowSignals(expr, itemVar);
  if (!indexVar || shadowed.has(indexVar)) return { expression, signals };
  const renamed = replaceReferences(expression, indexVar, `${indexVar}$()`);
  return { expression: renamed, signals: renamed === expression ? signals : [...signals, `${indexVar}$`] };
};

/** How the directives in a row read it: their expressions and their templates, through the row's signals */
export interface RowReferences {
  itemVar: string;
  expression: (expr: string) => ThroughRow;
  /** `shadowed`: the names of the rows of a list nested in the row */
  template: (source: string, shadowed?: readonly (string | undefined)[]) => string;
  /** The row's signals that are read */
  used: Set<string>;
}

const rowReferences = (itemVar: string, indexVar: string | undefined): RowReferences => {
  const used = new Set<string>();
  const expression = (expr: string, shadowed?: ReadonlySet<string | undefined>): ThroughRow => {
    const through = throughRow(expr, itemVar, indexVar, shadowed);
    for (const signal of through.signals) used.add(signal);
    return through;
  };
  const template = (source: string, shadowed: readonly (string | undefined)[] = []): string => {
    const inner = new Set(shadowed);
    return applyEdits(
      source,
      findTemplateExpressions(source).map((span) => ({
        start: span.start,
        end: span.end,
        replacement: `\${${expression(span.expression, inner).expression}}`,
      })),
    );
  };
  return { itemVar, expression: (expr) => expression(expr), template, used };
};

/** THANE016 for an element ref in a list row: each row has its element, and one ref would name only one of them */
export const refInRow = (name: string): TemplateError =>
  new TemplateError(
    ErrorCode.TAG_VALUE,
    `The ref \`\${${name}}\` is in a list row, and a ref names one element while each row has one of its own.`,
    'Read the element the event happened on in a handler (`e.target`), or give the row a component that holds the ref.',
    `\${${name}}`,
  );

/** What to write for a row that is only a directive */
export const ROW_OF_DIRECTIVE_FIX =
  'Leave rows out in the list, `repeat(items().filter(…), row)`, or write the directive inside the one element of the row.';

/** THANE007 for a row that is not one element: `onlyDirective` when all it holds is a directive */
const rowRootError = (roots: number, onlyDirective: boolean, near?: string): TemplateError =>
  new TemplateError(
    ErrorCode.REPEAT_ROW_ROOT,
    (onlyDirective ? 'A `repeat()` row is only a directive' : `A \`repeat()\` row has ${roots} root elements`) +
      ', and a row is one element, which the list clones and keeps track of.',
    onlyDirective ? ROW_OF_DIRECTIVE_FIX : "Wrap the row's content in one element.",
    near,
  );

/**
 * THANE007 for a row as it is written: one element, with nothing beside it. The list clones a row from that
 * element, and moves and removes the row by it, so a directive beside it would put nodes in the list that no
 * row owns, and text beside it would never be shown. This reads the row before anything is compiled into it:
 * a branch pre-rendered into the row would otherwise pass for the row's element. `list` is the `repeat()` as
 * written.
 */
const checkRowRoot = (parsed: ParsedTemplate, list: string): void => {
  const row = parsed.html;
  const endOf = (element: HtmlElement): number =>
    element.closeTagEnd || (element.isVoid || element.isSelfClosing ? element.openTagEnd : row.length);
  const inRoot = (position: number): boolean =>
    parsed.roots.some((root) => position >= root.tagStart && position < endOf(root));
  const directives = parsed.bindings.filter(
    (binding) => (binding.type === 'whenElse' || binding.type === 'repeat') && !inRoot(binding.expressionStart),
  );

  // What is beside the root elements and the directives: a child component's placeholder, which becomes the
  // child's host element, a comment, which shows nothing, or text
  const blank = (text: string, start: number, end: number): string =>
    text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);
  let beside = row;
  for (const root of parsed.roots) beside = blank(beside, root.tagStart, endOf(root));
  for (const directive of directives) beside = blank(beside, directive.expressionStart, directive.expressionEnd);
  const children = beside.match(/<!--b\d+\.-->/g)?.length ?? 0;
  const text = beside.replace(/<!--[\s\S]*?-->/g, '').trim();

  const elements = parsed.roots.length + children;
  const first = directives[0];
  if (elements !== 1) {
    const onlyDirective = elements === 0 && first !== undefined && text === '';
    throw rowRootError(elements, onlyDirective, first ? row.slice(first.expressionStart, first.expressionEnd) : list);
  }
  if (!first && text === '') return;

  const what = first ? row.slice(first.expressionStart, first.expressionEnd) : text;
  const root = parsed.roots[0];
  throw new TemplateError(
    ErrorCode.REPEAT_ROW_ROOT,
    `\`${snippet(what, 40)}\` is beside the root element of a \`repeat()\` row, and a row is one element, which the list clones and keeps track of.`,
    root ? `Write it inside the row's \`<${root.tagName}>\`.` : "Wrap the row's content in one element.",
    what,
  );
};

/**
 * Throws for the first mistake in a template as it is written, or in a template of its directives. It is read when
 * the compiled template has one: a directive in a row is compiled from the row's rewritten text.
 */
export const checkWritten = (template: string, within: HtmlElement | undefined): void => {
  const parsed = parseHtmlTemplate(template, { within });
  for (const binding of parsed.bindings) {
    const { type, element, itemTemplate, thenTemplate, elseTemplate } = binding;
    if (type === 'repeat' && !binding.componentRow) {
      const list = template.slice(binding.expressionStart, binding.expressionEnd);
      checkRowRoot(parseHtmlTemplate(itemTemplate!, { within: element }), list);
    }
    for (const nested of [itemTemplate, thenTemplate, elseTemplate]) if (nested) checkWritten(nested, element);
  }
};

/** The order of two places in a row: by their depth, then by the elements before them */
const byPlace = (a: readonly number[], b: readonly number[]): number => {
  const at = a.findIndex((step, i) => step !== b[i]);
  return a.length - b.length || (at === -1 ? 0 : a[at]! - b[at]!);
};

/**
 * A row's template without its values, and where in it each bound element is:
 *   <tr data-id="${item.id}"><td><span>${item.label}</span></td></tr>
 * is cloned as
 *   <tr><td><span></span></td></tr>
 */
export const generateStaticRepeatTemplate = (
  rep: Pick<RepeatBlock, 'template' | 'itemBindings' | 'itemEvents' | 'signalBindings' | 'foreign'>,
): StaticTemplateInfo => {
  const { template, itemBindings, signalBindings, foreign } = rep;
  const parsed = parseHtmlTemplate(template, { within: foreign && foreignElement(foreign) });

  // Rows are cloned from one element and reconciled by that element. The row as written was checked
  // (checkRowRoot); this is the row as compiled, where what stood for an element may have turned out not to be
  // one (a fragment of another module is mounted at a comment)
  if (parsed.roots.length !== 1) {
    // A row that is only directives is only their anchor comments.
    throw rowRootError(parsed.roots.length, parsed.roots.length === 0 && /<!--[ib]\d+[(|).]-->/.test(template));
  }

  // Where each marked element is
  const places = new Map<string, number[]>();
  const place = (element: HtmlElement, path: number[]): void => {
    const mark = element.attributes.get(BOUND_MARK)?.value;
    if (mark !== undefined && !places.has(mark)) places.set(mark, path);
    element.children.forEach((child, i) => place(child, [...path, i]));
  };
  place(parsed.roots[0]!, []);
  const pathOf = (id: string): number[] => {
    const path = places.get(id);
    if (path) return path;
    throw new TemplateError(
      ErrorCode.PLUGIN_ERROR,
      'Internal compiler error: the path to a bound element in a `repeat()` row could not be computed.',
      REPORT_IT,
    );
  };

  // A when() / whenElse() branch pre-rendered in the row is emitted exactly as its own template, which
  // its initializer's paths are computed on: it is set aside, by its opening anchor, while the
  // row's own markup is processed, and put back after.
  const branches = new Map<string, string>();
  let staticHtml = template.replace(
    /<!--(b\d+)([(|])-->([\s\S]*?)(?=<!--\1[|)]-->)/g,
    (_match, id: string, kind: string, content: string) => {
      branches.set(id + kind, content);
      return `<!--${id}${kind}-->`;
    },
  );

  // Strip ALL remaining ${...} template expressions from the static HTML.
  // By this point, component-level signal bindings have already been replaced
  // with <!--bN-->value comment markers, and event bindings have been
  // extracted. The only ${...} expressions left are item-variable bindings,
  // which are handled at runtime via the element binding paths — so they must
  // all be removed from the static template.
  // Property-bound attributes (checked, disabled, value, …) must not ship in the template, whether they read
  // the item or a signal of the component
  staticHtml = staticMarkup(staticHtml, writtenAsProperties([...itemBindings, ...(signalBindings ?? [])]));

  // The marks stay: the row's code finds its text markers, anchors and child hosts by them in the
  // template as emitted, which is written without them

  // Mixed-content text bindings need: <!--iN--> + text node + <!----> boundary, so that the
  // binding's text node exists on its own for the row's path to reach it.
  staticHtml = staticHtml
    .replace(/(<!--[ib]\d+-->)/g, '$1 <!---->')
    .replace(/<!--(b\d+[(|])-->/g, (open, key: string) => open + (branches.get(key) ?? ''));

  const byElement = new Map<string, ItemBinding[]>();
  const mixedBindings: StaticTemplateInfo['mixedBindings'] = [];
  for (const binding of itemBindings) {
    const { elementId } = binding;
    if (binding.textBindingMode === 'commentMarker') continue; // reached through its marker
    if (binding.outerSignalNames) mixedBindings.push({ ...binding, path: pathOf(elementId) });
    else if (byElement.has(elementId)) byElement.get(elementId)!.push(binding);
    else byElement.set(elementId, [binding]);
  }
  return {
    staticHtml,
    elementBindings: [...byElement]
      .map(([id, bindings]) => ({ path: pathOf(id), bindings }))
      .sort((a, b) => byPlace(a.path, b.path)),
    signalElementBindings: signalBindings
      .filter(({ type }) => type !== 'text')
      .map((binding) => ({ ...binding, path: pathOf(binding.id) })),
    signalCommentBindings: signalBindings.filter(({ type }) => type === 'text'),
    mixedBindings,
    eventPaths: new Map(rep.itemEvents.map(({ elementId }) => [elementId, pathOf(elementId)])),
  };
};

/**
 * The element whose only content is the row text binding at [start, end), or null. The parent is
 * the innermost element whose content holds the binding. An element the parser left unclosed
 * (closeTagStart 0) holds nothing, and text outside every element is never sole content. A
 * sole-content binding is rendered through its element's text node; any other through a comment
 * marker.
 */
const soleContentParent = (parsed: ParsedTemplate, start: number, end: number): HtmlElement | null => {
  // Pre-order: each element that holds the binding comes after its ancestors, so the last is the innermost
  const holders: HtmlElement[] = [];
  walkElements(parsed.roots, (el) => {
    if (el.openTagEnd <= start && end <= el.closeTagStart) holders.push(el);
  });
  const parent = holders[holders.length - 1];
  if (!parent || parent.children.length > 0) return null;
  return parsed.html.slice(parent.openTagEnd, parent.closeTagStart).trim() === parsed.html.slice(start, end)
    ? parent
    : null;
};

/**
 * The signals a row expression reads other than the row's own item, index and row signals, found
 * the way component bindings find theirs: `it.name.toUpperCase()` reads none.
 */
const outerSignalsOf = (expr: string, itemVar: string, indexVar: string | undefined): string[] =>
  extractSignalsFromExpression(expr).filter((name) => name !== itemVar && name !== `${itemVar}$` && name !== indexVar);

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
 * A `repeat()` of a template (`around`, its text), with its row processed. In a row of another list (`row`), the
 * list and what its own rows hold read that row through its signals.
 */
export const processList = (
  binding: ParsedBindingInfo,
  around: string,
  values: FirstValues,
  ids: Ids,
  row?: RowReferences,
): RepeatBlock => {
  const { element, indexVar } = binding;
  const itemVar = binding.itemVar!;
  const items = row?.expression(binding.itemsExpression!);
  const id = nextId(ids);

  const template = row ? row.template(binding.itemTemplate!, [itemVar, indexVar]) : binding.itemTemplate!;
  const parsed = parseHtmlTemplate(template, { within: element });
  reportParseDiagnostics(parsed);
  if (!binding.componentRow) checkRowRoot(parsed, around.slice(binding.expressionStart, binding.expressionEnd));

  const references = rowReferences(itemVar, indexVar);
  const { edits, ...directives } = processDirectives(parsed, values, ids, references);
  const directiveStarts = new Set(edits.map((edit) => edit.start));
  const elements = createBoundElements();
  const itemBindings: ItemBinding[] = [];
  const itemEvents: RepeatBlock['itemEvents'] = [];
  const signalBindings: SimpleBinding[] = [];

  const readsRow = (expr: string): boolean =>
    expressionReferencesIdentifier(expr, itemVar) || (!!indexVar && expressionReferencesIdentifier(expr, indexVar));
  /**
   * Whether the row writes a value itself, from its item. One that reads a signal and nothing of the row is a signal
   * binding, and so is one that is followed as it runs (TRACKED), whatever it reads: it reads the row through the
   * row's signals, as what a row nests does, and so follows it. Every other one is the row's to write: one that
   * reads neither (`${label}`) is written like one that reads the item.
   */
  const isRows = (expressions: readonly string[]): boolean => {
    const signals = expressions.flatMap(extractSignalsFromExpression);
    return !signals.includes(TRACKED) && (signals.length === 0 || expressions.some(readsRow));
  };
  /** The signals of the component that a value of the row reads beside its item: it follows them too */
  const outerSignals = (expr: string): { outerSignalNames?: string[] } => {
    const names = outerSignalsOf(expr, itemVar, indexVar);
    return names.length > 0 ? { outerSignalNames: names } : {};
  };

  // ── The row's events, and the bindings to signals of the component ──
  for (const parsedBinding of parsed.bindings) {
    const { type, property, signalName } = parsedBinding;
    if (type === 'whenElse' || type === 'repeat') continue;
    if (type === 'ref') throw refInRow(parsedBinding.handlerExpression!);
    if (type === 'event') {
      // Every handler on a row element is a row event, whether or not it mentions the item:
      // rows do not exist when the component binds, so a root-level listener would attach to
      // nothing. The row's delegated (or per-row) listener calls it with the event.
      itemEvents.push({
        elementId: elements.idOf(parsedBinding.element, () => nextId(ids)),
        eventName: parsedBinding.eventName!,
        modifiers: parsedBinding.eventModifiers ?? [],
        handlerExpression: parsedBinding.handlerExpression!,
      });
      edits.push(replaceBinding(parsedBinding, ''));
      continue;
    }
    const signalNames = parsedBinding.signalNames ?? [signalName];
    const full = parsedBinding.jsExpression || parsedBinding.fullExpression || '';
    const tracked = signalNames.includes(TRACKED);
    if (full && !tracked && readsRow(full)) continue;

    const marker = nextId(ids);
    // Keep the expression when it is more than a bare read, so `user().name` writes the
    // member and not the object, and subscribe to every signal it reads.
    // The parser records a bare read as its full ${…} text; strip the braces before deciding
    const written = full.replace(/^\s*\$\{([\s\S]*)\}\s*$/, '$1').trim();
    const expression = tracked ? references.expression(written).expression : written;
    // A bare read of the signal itself: `total()` of a helper is a call, which reads the signals in it
    const isBareRead = !expression || expression === `${signalName}()`;
    signalBindings.push({
      id: type === 'text' ? marker : elements.idOf(parsedBinding.element, () => marker),
      signalName,
      type,
      ...(property ? { property } : {}),
      // A property with the attribute's meaning is written instead (`disabled`, `checked`, `value`), as at a
      // component's top level: setAttribute('disabled', false) would disable the element
      ...domPropertyFor(parsedBinding),
      ...(isBareRead ? {} : { expression, signalNames }),
    });
    if (type !== 'text') continue;
    const { expressionStart, expressionEnd } = parsedBinding;
    edits.push(replaceBinding(parsedBinding, `<!--${marker}-->${template.slice(expressionStart, expressionEnd)}`));
  }

  // ── The texts the row writes. The expressions stay in the markup: the static row template strips them, and
  //    the row's code is generated from the bindings ──
  const attributes: { valueStart: number; end: number }[] = [];
  walkElements(parsed.roots, (el) => void attributes.push(...el.attributes.values()));
  const soleTexts: { parent: HtmlElement; text: ItemBinding }[] = [];
  for (const { start, end, expression } of findTemplateExpressions(template)) {
    if (directiveStarts.has(start) || !isRows([expression])) continue;
    if (attributes.some((attribute) => start >= attribute.valueStart && end <= attribute.end)) continue;
    const parent = soleContentParent(parsed, start, end);
    const text: ItemBinding = {
      elementId: nextId(ids, 'i'),
      type: 'text',
      expression,
      // sole-content → the element's placeholder Text node; mixed-content → comment marker
      textBindingMode: parent ? 'textNode' : 'commentMarker',
      ...outerSignals(expression),
    };
    itemBindings.push(text);
    // An element whose sole content is the binding has its whole content written: whitespace around the binding
    // would only be a node every row clones. Beside other content, a marker locates the text node
    if (parent) {
      soleTexts.push({ parent, text });
      edits.push({ start: parent.openTagEnd, end: parent.closeTagStart, replacement: `\${${expression}}` });
    } else edits.push({ start, end, replacement: `<!--${text.elementId}-->\${${expression}}` });
  }

  // ── The attributes the row writes ──
  walkElements(parsed.roots, (el) => {
    for (const { name, value, start, end } of attributesInOrder(el)) {
      if (name.startsWith('@')) continue;
      const spans = findTemplateExpressions(value);
      const expressions = spans.map((span) => span.expression);
      if (expressions.length === 0 || !isRows(expressions)) continue;
      // One binding per attribute. With static text around the expression, or several
      // expressions, the value is the whole attribute as a template literal
      // (`class="row ${item.kind}"` writes `row a`); otherwise it is the expression itself.
      const staticText = stripTemplateExpressions(value);
      const hasStatic = expressions.length > 1 || staticText.trim() !== '';
      const expression = hasStatic ? valueLiteral(value, spans) : expressions[0]!;
      const domProperty = attributeDomProperty(name, el);
      itemBindings.push({
        elementId: elements.idOf(el, () => nextId(ids, 'i')),
        type: 'attr',
        property: name,
        domProperty,
        expression,
        ...outerSignals(expression),
        // What the static template ships for this attribute once every expression is stripped.
        // Property-bound and mixed attributes ship nothing useful, so the first write always happens.
        staticValue: (domProperty && domProperty !== 'className') || hasStatic ? undefined : staticText,
      });
      edits.push({ start, end, replacement: `${name}="\${${expression}}"` });
    }
  });

  // The parent of a sole text is a bound element like any other, with one id for all that is bound on it
  for (const { parent, text } of soleTexts) text.elementId = elements.idOf(parent, () => text.elementId);
  edits.push(...elements.marks());
  for (const edit of isPreformatted(element) ? [] : whitespaceEdits(template, 'trim')) {
    // An element whose sole content is a binding has had that content written whole
    if (!soleTexts.some(({ parent }) => parent.openTagEnd <= edit.start && edit.end <= parent.closeTagStart))
      edits.push(edit);
  }

  return {
    id,
    signalNames: signalsFollowed(binding, items, row?.itemVar),
    itemsExpression: items?.expression ?? binding.itemsExpression!,
    itemVar,
    indexVar,
    template: applyEdits(template, edits),
    foreign: foreignContent(element),
    componentRow: binding.componentRow && { ...binding.componentRow },
    emptyTemplate: emptyTemplateOf(binding),
    trackByFn: binding.trackByFn,
    itemBindings,
    itemEvents,
    signalBindings,
    rowSignalVars: [...references.used],
    ...directives,
  };
};
