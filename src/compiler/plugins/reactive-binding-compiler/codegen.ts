/**
 * Code generation for reactive binding compiler
 *
 * Generates JavaScript code for bindings, subscriptions, static templates,
 * imports, and the body of the component's binding function.
 */

import { KEY_MODIFIERS, keyModifiers, listenerOptions, needsOwnListener } from '../../utils/event-modifiers.js';
import type {
  BindingInfo,
  ChildCall,
  ChildMount,
  ConditionalBlock,
  EmitOptions,
  EventBinding,
  ExpressionBinding,
  ItemEventBinding,
  LiveProp,
  ItemBinding,
  RepeatBlock,
  SimpleBinding,
  StaticTemplateInfo,
  TemplatePart,
  WhenElseBlock,
} from './types.js';
import { isExpressionBinding, isSimpleBinding } from './types.js';
import { generateStaticRepeatTemplate } from './repeat-analysis.js';
import {
  toCamelCase,
  BIND_FN,
  replaceReferences,
  parseArrowFunction,
  isFunctionExpressionText,
  expressionCallsIdentifier,
  expressionIsNeverNullish,
  expressionReferencesIdentifier,
} from '../../utils/index.js';
import { SELECT_VALUE, TRACKED, escapeTemplateLiteral, type ForeignRoot } from '../../utils/html-parser/index.js';
import { buildDomModel, cookTemplateText, hasTextContent, type DomModel, type DomNode } from './dom-model.js';
import { BOUND_MARK, stripMarks } from './template-utils.js';
import { hostTag } from './child-hosts.js';
import { ErrorCode, REPORT_IT, TemplateError } from '../../errors.js';
import { keyProperty } from './list-features.js';
import type { ImportInfo } from '../../types.js';
import type { GeneratedInitBindingsArtifact, RuntimeHelperName } from '../../../contracts/index.js';
import {
  HOT_RUNTIME_HELPER,
  HOT_RUNTIME_SPECIFIER,
  INTERNAL_RUNTIME_SPECIFIER,
  PUBLIC_RUNTIME_SPECIFIER,
} from '../../../contracts/index.js';

/** The array that a binding function is given for what ends with the template it binds */
export const CLEANUPS = '_subs';

// ============================================================================
// A list's key and rows
// ============================================================================

/** Puts a row that is made alone into the page. Not `_ref.before(_el)`, which takes longer (see `put` in list.ts) */
const PLACE_ROW = '_ref.parentNode.insertBefore(_el, _ref)';

/** How a list's rows are found again: `setup` declares its key function, `arg` is what the list takes, `of` a new row's key */
interface ListKey {
  setup: string[];
  arg: string;
  of: string;
}

/**
 * A list's key: a property's name as a string, when the key only reads one (see keyProperty); otherwise the key
 * function, or the index. A production build leaves the list's code for key functions, or for the index, out of the
 * runtime when its read of the app's lists found none (list-features.ts): a list that needs what was left out, or
 * that the read did not find, stops the build.
 */
const listKey = (rep: RepeatBlock, usesIndex: boolean, emit: EmitOptions, item: string, index: string): ListKey => {
  const keyProp = rep.trackByFn ? keyProperty(rep.trackByFn) : null;
  if (emit.lists && !emit.lists.lists) {
    throw new TemplateError(
      ErrorCode.PLUGIN_ERROR,
      "Internal compiler error: the build's read of the app's lists did not find this `repeat()`.",
      REPORT_IT,
    );
  }
  const lacks = !emit.lists
    ? undefined
    : !keyProp && !emit.lists.keyFunctions
      ? 'keys its rows by a function'
      : usesIndex && !emit.lists.rowIndex
        ? "reads its row's index"
        : undefined;
  if (lacks) {
    throw new TemplateError(
      ErrorCode.PLUGIN_ERROR,
      `Internal compiler error: this \`repeat()\` ${lacks}, and the build's read of the app's lists left that out of the runtime.`,
      REPORT_IT,
    );
  }
  if (keyProp) return { setup: [], arg: `'${keyProp}'`, of: `${item}.${keyProp}` };
  if (!rep.trackByFn) return { setup: [], arg: '(_, i) => i', of: index };
  const name = `_kf_${rep.id}`;
  return { setup: [`const ${name} = ${rep.trackByFn};`], arg: name, of: `${name}(${item}, ${index})` };
};

const _repeatSourceRe = /^\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\(\)\s*$/;

const extractRepeatSourceExpression = (itemsExpression: string): string | null => {
  const match = _repeatSourceRe.exec(itemsExpression.trim());
  return match?.[1] ?? null;
};

/**
 * What a list subscribes to: the signals its source reads, as the detector names them. A source that is a
 * function of the component, `rows()`, is followed on the signals that function reads, and not on `rows`,
 * which has nothing to subscribe to. Where the detector names none, a source that is one call is the name
 * called: a row's own signal, which the compiler declares.
 */
const buildRepeatSubscriptionSources = (rep: RepeatBlock): string[] => {
  if (rep.signalNames.length > 0) return [...new Set(rep.signalNames)];
  const directSource = extractRepeatSourceExpression(rep.itemsExpression);
  return directSource ? [directSource] : [];
};

// ============================================================================
// Navigation Helper
// ============================================================================

/**
 * Convert a child-index path to firstElementChild/nextElementSibling navigation.
 * Avoids HTMLCollection creation from .children[N] access.
 * @example pathToSiblingNav('_el', [1, 0]) → '_el.firstElementChild.nextElementSibling.firstElementChild'
 */
const pathToSiblingNav = (root: string, path: number[]): string => {
  let expr = root;
  for (const idx of path) {
    expr += '.firstElementChild';
    for (let s = 0; s < idx; s++) expr += '.nextElementSibling';
  }
  return expr;
};

/** True when generated statements read `name` as a variable (a property of that name does not count). */
const codeReferences = (statements: string[], name: string): boolean =>
  expressionReferencesIdentifier(`() => {\n${statements.join('\n')}\n}`, name);

/** True when generated statements call `name` itself (`name()`), as a row calls an item that is a signal. */
const codeCalls = (statements: string[], name: string): boolean =>
  expressionCallsIdentifier(`() => {\n${statements.join(';\n')}\n}`, name);

// ============================================================================
// Scopes: where compiled code finds the nodes it binds
// ============================================================================

/**
 * How the code of one template reaches the nodes it binds (bound elements and child hosts, text
 * nodes, directive, list and child anchors), without ids and without searching. `at(id, name)` is
 * the expression for the node marked `id`: an element's BOUND_MARK, or an anchor comment's data
 * (`b3(`, `b3.`); `text(id, name)` is the text node after the text marker `id` (`<!--b3-->`). `name`
 * is the variable the caller wants it in. `head` holds the declarations they needed, which the
 * caller emits before any statement that changes the DOM: a path is only valid on the template as
 * it was cloned.
 */
interface NavScope {
  at: (id: string, name: string) => string;
  text: (id: string, name: string) => string;
  head: string[];
}

/** Whether markup has an element, which is an SVG one or a MathML one by where it is read; text and comments are not */
const hasElement = (html: string): boolean => /<[a-z]/i.test(html);

/**
 * A branch's markup as a template literal holds it. Where the branch stands in an `<svg>` or a `<math>`, one is
 * written around it, for the browser to read it as that, which the runtime takes off (runtime/foreign.ts).
 */
const markupIn = (html: string, foreign: ForeignRoot | undefined): string => {
  const markup = escapeTemplateLiteral(stripMarks(html));
  return foreign && hasElement(html) ? `<${foreign} _>${markup}</${foreign}>` : markup;
};

/** The call that makes a `<template>` of a row, a fragment or an empty list */
const templateCall = (html: string, foreign: ForeignRoot | undefined, use: (helper: RuntimeHelperName) => string) =>
  `${use(foreign && hasElement(html) ? BIND_FN.FOREIGN_TEMPLATE : BIND_FN.TEMPLATE)}(\`${markupIn(html, foreign)}\`)`;

/**
 * The tree the browser builds of a template as it is emitted (see dom-model.ts). An element the browser
 * drops is not in it: one that something is bound to (it carries the mark) is the template's fault.
 */
const modelOf = (html: string, foreign?: ForeignRoot): DomModel => {
  const model = buildDomModel(cookTemplateText(html), foreign);
  const lost = model.dropped.find((element) => element.attrs.has(BOUND_MARK));
  if (lost) throw new TemplateError(ErrorCode.TEMPLATE_STRUCTURE, lost.problem, lost.fix, `<${lost.tag}`);
  return model;
};

function* nodesOf(nodes: DomNode[]): Generator<DomNode> {
  for (const n of nodes) {
    yield n;
    yield* nodesOf(n.children);
  }
}

const structureError = (model: DomModel): Error =>
  new TemplateError(ErrorCode.TEMPLATE_STRUCTURE, model.problems[0]!.problem, model.problems[0]!.fix);

const lostNode = (): Error =>
  new TemplateError(
    ErrorCode.PLUGIN_ERROR,
    "Internal compiler error: a bound node's position in its template could not be found.",
    REPORT_IT,
  );

/** What to write in place of a `${…}` in the content of an element whose content is text */
const TEXT_ELEMENT_FIX: Record<string, string> = {
  textarea:
    'Bind its value in the tag: `<textarea value=${note()}></textarea>`, or `bind:value=${note}` for a signal it writes.',
  title:
    "Set the title in code: a route's `meta: { title }`, `setMeta({ title })` from `thane/router`, or `document.title` in an `effect()`.",
  noscript:
    'Write what it says into the template, or into index.html: an app that runs has its scripts, and never shows it.',
  style:
    "Put the rules in the component's `styles`, and bind what changes as a `class:name` or a `style` attribute of an element.",
};

/** THANE009: a `${…}` in the content of `<tag>` */
const boundInText = (tag: string): Error =>
  new TemplateError(
    ErrorCode.TEMPLATE_STRUCTURE,
    `A \`\${…}\` is written in the content of a \`<${tag}>\`, which the browser reads as text: nothing there can be bound.`,
    TEXT_ELEMENT_FIX[tag] ??
      `Take the \`\${…}\` out of the \`<${tag}>\`: a template binds the content and the attributes of elements.`,
    `<${tag}`,
  );

/**
 * THANE009 when the node marked `id` is not a node at all: its marker stands in the content of a `<textarea>`,
 * a `<title>`, a `<style>` or a `<script>`, where the browser reads everything as text.
 */
const inTextElement = (model: DomModel, id: string): Error | null => {
  for (const node of nodesOf(model.roots)) {
    const parent = node.parent;
    if (node.kind !== 'text' || !parent || !hasTextContent(parent.tag)) continue;
    if (!node.data.includes(`<!--${id}-->`) && !node.data.includes(`${BOUND_MARK}="${id}"`)) continue;
    return boundInText(parent.tag);
  }
  return null;
};

/** The node marked `id` in a template's model; its absence is a compiler bug. */
const markedNode = (model: DomModel, id: string): DomNode => {
  if (model.problems.length > 0) throw structureError(model);
  for (const node of nodesOf(model.roots)) {
    if (node.kind === 'comment' ? node.data !== id : node.attrs.get(BOUND_MARK) !== id) continue;
    // A template's `<noscript>` holds elements, and no visitor of a running app sees them. A prerendered page does
    // hold them, as text that nothing escaped
    for (let above = node.parent; above; above = above.parent) {
      if (above.tag === 'noscript') throw boundInText('noscript');
    }
    return node;
  }
  throw inTextElement(model, id) ?? lostNode();
};

/** The text node a text binding writes: the one after its marker comment. */
const textAfter = (model: DomModel, marker: DomNode): DomNode => {
  const siblings = marker.parent ? marker.parent.children : model.roots;
  const text = siblings[siblings.indexOf(marker) + 1];
  if (text?.kind !== 'text') throw lostNode();
  return text;
};

/** Where a search starts: a node the code already holds (`node` null: the component root, `r`). */
interface NavSource {
  node: DomNode | null;
  expr: string;
  cost: number;
}

/**
 * The moves from `n` (null: the component root, whose last children are the template's top-level
 * nodes): the node each property reaches. A template's top-level nodes have no siblings or parent
 * outside it. An element target is reached with element steps only, which do not depend on the
 * text nodes around it.
 */
const movesFrom = (model: DomModel, n: DomNode | null, elementsOnly: boolean): [DomNode, string][] => {
  const moves: [DomNode, string][] = [];
  const isElement = (c: DomNode) => c.kind === 'element';
  const kids = n ? n.children : model.roots;
  if (kids.length > 0) {
    const els = kids.filter(isElement);
    if (!elementsOnly) {
      if (n) moves.push([kids[0]!, 'firstChild']);
      moves.push([kids[kids.length - 1]!, 'lastChild']);
    }
    if (els.length > 0) {
      if (n) moves.push([els[0]!, 'firstElementChild']);
      moves.push([els[els.length - 1]!, 'lastElementChild']);
    }
  }
  if (n) {
    const siblings = n.parent ? n.parent.children : model.roots;
    const i = siblings.indexOf(n);
    if (!elementsOnly) {
      if (i + 1 < siblings.length) moves.push([siblings[i + 1]!, 'nextSibling']);
      if (i > 0) moves.push([siblings[i - 1]!, 'previousSibling']);
    }
    const next = siblings.slice(i + 1).find(isElement);
    if (next) moves.push([next, 'nextElementSibling']);
    const previous = siblings.slice(0, i).reverse().find(isElement);
    if (previous) moves.push([previous, 'previousElementSibling']);
    if (n.parent) moves.push([n.parent, 'parentNode']);
  }
  return moves;
};

/** The shortest expression (in characters) that reaches `target` from one of `sources`. */
const shortestPath = (model: DomModel, sources: NavSource[], target: DomNode): string => {
  const elementsOnly = target.kind === 'element';
  const open = [...sources];
  const done = new Set<DomNode | null>();
  while (open.length > 0) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i]!.cost < open[best]!.cost) best = i;
    const cur = open.splice(best, 1)[0]!;
    if (cur.node === target) return cur.expr;
    if (done.has(cur.node)) continue;
    done.add(cur.node);
    for (const [next, prop] of movesFrom(model, cur.node, elementsOnly)) {
      if (!done.has(next)) open.push({ node: next, expr: `${cur.expr}.${prop}`, cost: cur.cost + prop.length + 1 });
    }
  }
  throw new TemplateError(
    ErrorCode.PLUGIN_ERROR,
    'Internal compiler error: there is no path to a bound node.',
    REPORT_IT,
  );
};

/**
 * A scope over one template. Each target is declared once as `name` (in `head`), from the shortest
 * path out of the scope's sources and the targets declared before it; `direct` can answer without a
 * declaration (the component scope's `_ns[i]` elements).
 */
const createScope = (
  model: DomModel,
  indent: string,
  sources: NavSource[],
  direct?: (node: DomNode) => string | undefined,
): NavScope => {
  const head: string[] = [];
  const known = [...sources];
  const declared = new Set<string>();
  const declare = (node: DomNode, name: string): string => {
    head.push(`${indent}const ${name} = ${shortestPath(model, known, node)};`);
    declared.add(name);
    known.push({ node, expr: name, cost: 2 });
    return name;
  };
  return {
    head,
    at: (id, name) => {
      if (declared.has(name)) return name;
      const node = markedNode(model, id);
      return direct?.(node) ?? declare(node, name);
    },
    text: (id, name) => (declared.has(name) ? name : declare(textAfter(model, markedNode(model, id)), name)),
  };
};

/**
 * The component template's scope. The registration factory hands `__b` the template's elements in
 * document order (`_ns`, listed from the clone before it is inserted), so an element is `_ns[i]`; any
 * other node is reached from one of them, or from the component root's last children (`_r`).
 */
const componentScope = (model: DomModel): NavScope & { usesRoot: () => boolean } => {
  const scope = createScope(
    model,
    '    ',
    [
      ...model.elements.map((el) => ({ node: el, expr: `_ns[${el.order}]`, cost: 5 + String(el.order).length })),
      { node: null, expr: '_r', cost: 2 },
    ],
    (node) => (node.kind === 'element' ? `_ns[${node.order}]` : undefined),
  );
  return {
    ...scope,
    usesRoot: () => scope.head.some((line) => line.includes(' = _r.')),
  };
};

/** A directive branch's scope, reached from the branch's first node (`_c`), which the runtime passes. */
const branchScope = (model: DomModel, indent: string): NavScope =>
  model.roots.length > 0
    ? createScope(model, indent, [{ node: model.roots[0]!, expr: '_c', cost: 2 }])
    : createScope(model, indent, []);

/** Whether an attribute says which values an input takes: a range takes none beyond its `max` */
const isLimit = (property: string | undefined): boolean => /^(?:min|max|step|type)$/i.test(property ?? '');

/** Whether a binding writes the `value` of an element that has an expression for a limit of it */
const isLimited = (binding: BindingInfo, all: readonly BindingInfo[]): boolean =>
  binding.property === 'value' && all.some((b) => b.id === binding.id && isExpressionBinding(b) && isLimit(b.property));

/** Whether a binding writes an attribute that the runtime leaves out for `null` and `undefined` (see attributeWrite). */
const canLeaveOut = (binding: {
  type: string;
  property?: string | undefined;
  domProperty?: string | undefined;
}): boolean =>
  binding.type === 'attr' && !!binding.property && !binding.property.startsWith('class:') && !binding.domProperty;

/** The DOM properties that hold text: `null` or `undefined` assigned to one would show as the word */
const TEXT_PROPERTIES: ReadonlySet<string> = new Set(['className', 'value']);

/**
 * The write for a dynamic attribute: `class:name` toggles its class; through a DOM property when the analysis
 * found one with identical semantics (`class` → `className` on HTML elements), otherwise through the runtime's
 * attribute write, which leaves the attribute out for `null` and `undefined`. The helper is recorded as used
 * where the component's code is put together (generateInitBindingsFunction), from the code itself.
 *
 * `class` and `value` are properties that hold text, so `null` and `undefined` are written to them as no text:
 * what leaving the attribute out comes to. A binding whose expression can give neither (text, a template, a
 * conditional of two) keeps the plain write.
 */
const attributeWrite = (
  target: string,
  binding: { property?: string | undefined; domProperty?: string | undefined; expression?: string | undefined },
  value: string,
): string =>
  binding.property?.startsWith('class:')
    ? `${target}.classList.toggle('${binding.property.slice(6)}', !!(${value}))`
    : binding.domProperty === SELECT_VALUE
      ? `${BIND_FN.SELECT_VALUE}(${target}, ${value})`
      : binding.domProperty
        ? TEXT_PROPERTIES.has(binding.domProperty) &&
          !(binding.expression !== undefined && expressionIsNeverNullish(binding.expression))
          ? `${target}.${binding.domProperty} = (${value}) ?? ''`
          : `${target}.${binding.domProperty} = ${value}`
        : `${BIND_FN.ATTRIBUTE}(${target}, '${binding.property}', ${value})`;

// ============================================================================
// Redundancy-guarded writes
// ============================================================================

/** A binding's first write and its guarded re-write, sharing one guard variable. */
interface GuardedWrite {
  fill: string;
  update: string;
}

/**
 * Wrap a DOM write in a redundancy guard. The guard variable keeps the last value written
 * for this binding, so a re-evaluation that produces the same value skips the DOM write —
 * a skipped `setAttribute`/`textContent` write is several times cheaper than the write.
 *
 * `fill` is the first write after cloning. When the static template already ships the
 * attribute as the empty string, the first write is skipped for an empty result too.
 *
 * @example guardedWrite('_p0', (v) => `_e0.textContent = ${v}`, 'item.label')
 *   fill:   _e0.textContent = _p0 = item.label
 *   update: if (_p0 !== (_p0 = item.label)) _e0.textContent = _p0
 */
const guardedWrite = (
  guardVar: string,
  write: (value: string) => string,
  expr: string,
  staticValue?: string | undefined,
  updateGuardVar: string = guardVar,
): GuardedWrite => ({
  fill: staticValue === '' ? `if ((${guardVar} = ${expr}) !== '') ${write(guardVar)}` : write(`${guardVar} = ${expr}`),
  update: `if (${updateGuardVar} !== (${updateGuardVar} = ${expr})) ${write(updateGuardVar)}`,
});

/**
 * Where a row-local variable lives once it is kept on the managed record instead of in a
 * per-row closure: `_p0` → `_m.p0`. Used by the shared update function of lean rows.
 */
const recordField = (local: string): string => `_m.${local.slice(1)}`;

// ============================================================================
// Selection bindings: one subscription per list instead of one per row
// ============================================================================

/** A row attribute of the form `signal() === item.<key> ? on : off`, resolved to its two values. */
interface SelectionBinding {
  signalName: string;
  onValue: string;
  offValue: string;
}

/** The selection pattern, with `ITEM` standing for the row's item name */
const _selectionRe =
  /^\s*(?:(\w+)\(\)\s*(===|!==)\s*ITEM\.(\w+)|ITEM\.(\w+)\s*(===|!==)\s*(\w+)\(\))\s*\?\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*$/;

/**
 * Recognise a selection binding: `signal() === item.<key> ? 'on' : 'off'` (or `!==`, or the
 * operands swapped) where `item` is the row's item and `<key>` the repeat's trackBy property.
 * Such a value depends only on the row's key and the signal, so the compiler can replace N per-row
 * subscriptions with one subscription on the list that rewrites the two rows whose value changed,
 * found by their keys. Anything else keeps the general per-row path.
 */
const matchSelectionBinding = (
  expr: string,
  outerSignalNames: string[],
  keyProp: string | null,
  itemName: string,
): SelectionBinding | null => {
  if (!keyProp || outerSignalNames.length !== 1) return null;
  const m = new RegExp(_selectionRe.source.replaceAll('ITEM', itemName.replace(/\$/g, '\\$'))).exec(expr);
  if (!m) return null;
  const signalName = m[1] ?? m[6]!;
  const op = m[2] ?? m[5]!;
  const prop = m[3] ?? m[4]!;
  if (signalName !== outerSignalNames[0] || prop !== keyProp) return null;
  const first = m[7]!;
  const second = m[8]!;
  return op === '==='
    ? { signalName, onValue: first, offValue: second }
    : { signalName, onValue: second, offValue: first };
};

// ============================================================================
// Row item names
// ============================================================================

/**
 * The name a row factory gives the row's item: the source's own, so that an inner list's item shadows
 * an outer one exactly as the source's scoping does. Names that start with `_` are the compiler's own
 * in row code (the event parameter `_e`, `_el`, `_ref`, guards), so such an item is called `_item` there.
 */
const rowItemName = (rep: RepeatBlock): string => (rep.itemVar.startsWith('_') ? '_item' : rep.itemVar);

/** The code that mounts children: its statements, the expressions that mount each and give what ends it */
interface MountedChildren {
  setup: string[];
  cleanups: string[];
  /** In a row: the statements that give the children whose props read the row the props for its new item */
  updates: string[];
  /** Whether one of those reads the row's index */
  readsIndex: boolean;
}

/** Whether an expression of a row reads the row's item or its index; undefined when it reads neither */
const rowReads = (rep: RepeatBlock, expr: string): { index: boolean } | undefined => {
  const index = !!rep.indexVar && expressionReferencesIdentifier(expr, rep.indexVar);
  return index || expressionReferencesIdentifier(expr, rep.itemVar) ? { index } : undefined;
};

/** A row expression as the row factory reads it: the item under the factory's name for it */
const inRow = (rep: RepeatBlock, expr: string): string =>
  rep.itemVar === rowItemName(rep) ? expr : replaceReferences(expr, rep.itemVar, rowItemName(rep));

// ============================================================================
// Event Delegation Types & Helpers
// ============================================================================

/** A single event binding that can be dispatched via container-level delegation */
interface DelegatedEvent {
  path: number[];
  /** The handler as statements of the listener's body */
  handlerExpr: string;
  /** The handler as statements that cannot leave the listener: what runs when other handlers follow it */
  handlerCall: string;
  modifiers: string[];
}

/** Whether the element at `inner` is the one at `outer` or inside it (paths from the row's element) */
const isWithin = (outer: number[], inner: number[]): boolean =>
  outer.length <= inner.length && outer.every((step, i) => inner[i] === step);

/**
 * Turn a row event attribute's expression into statements for the row listener body, where
 * the event is `_e`. An arrow function is inlined (its parameter declared as `_e`); a function
 * expression or a plain reference is called with the event; any other expression, such as the call
 * `select(item.id)`, runs as written. An arrow is called too where it cannot be part of the listener: an async one,
 * and one that declares a name the listener has (`names`, the row's item and index).
 */
const inlineRowHandler = (handlerExpr: string, names: readonly string[]): string => {
  const call = `(${handlerExpr})(_e)`;
  const arrow = parseArrowFunction(handlerExpr);
  if (arrow) {
    if (arrow.isAsync || names.some((name) => arrow.declares.has(name))) return call;
    const body = arrow.isBlockBody ? arrow.body.slice(1, -1).trim() : arrow.body;
    const param = arrow.params.trim();
    if (param === '') return body;
    // A parameter that has the listener's own name is the event already: `const _e = _e` reads itself before it
    // is set. The listener of a `bind:value` is written with that name.
    if (param === '_e') return `{ ${body}; }`;
    return /^[A-Za-z_$][\w$]*$/.test(param) ? `{ const ${param} = _e; ${body}; }` : call;
  }
  if (isFunctionExpressionText(handlerExpr)) return call;
  const trimmed = handlerExpr.trim();
  return /^[A-Za-z_$][\w$.]*$/.test(trimmed) ? `${trimmed}(_e)` : handlerExpr;
};

/** A row's events: those the list's container listens for, by event, and those that need a listener on their element */
interface RowEvents {
  delegated: Map<string, DelegatedEvent[]>;
  own: (Omit<DelegatedEvent, 'handlerCall'> & { eventName: string })[];
}

/** Which of a row's events the list's container can listen for. `paths` says where their elements are. */
const rowEvents = (rep: RepeatBlock, paths: ReadonlyMap<string, number[]>): RowEvents => {
  const events: RowEvents = { delegated: new Map(), own: [] };
  const names = [rowItemName(rep), ...(rep.indexVar ? [rep.indexVar] : [])];
  // An event the list does not delegate, .self and .stop, and once, passive and capture, which are options of an
  // element's own listener
  const needsOwn = (evt: ItemEventBinding): boolean => needsOwnListener(evt.eventName, evt.modifiers);
  const owners = rep.itemEvents.filter(needsOwn);

  for (const evt of rep.itemEvents) {
    const { eventName, modifiers } = evt;
    const path = paths.get(evt.elementId)!;
    const handler = inRow(rep, evt.handlerExpression);
    const handlerExpr = inlineRowHandler(handler, names);
    // A handler on or inside an element that has a listener of its own for the event is a listener too: the
    // element's listener runs as the event passes it, which is before the event reaches the list's listener,
    // and with .stop the event never gets there
    if (
      needsOwn(evt) ||
      owners.some((other) => other.eventName === eventName && isWithin(paths.get(other.elementId)!, path))
    ) {
      events.own.push({ eventName, path, modifiers, handlerExpr });
      continue;
    }
    if (!events.delegated.has(eventName)) events.delegated.set(eventName, []);
    events.delegated.get(eventName)!.push({
      path,
      modifiers,
      handlerExpr,
      // An arrow function with a block body may return, which would leave the listener: where other handlers
      // follow it, it is called
      handlerCall: parseArrowFunction(handler)?.isBlockBody ? `(${handler})(_e)` : handlerExpr,
    });
  }
  return events;
};

/**
 * Build delegated listener statements — one addEventListener per event type on the container.
 * Each listener asks which row the event's target is in (`rowOf`) and dispatches. `captured`
 * names, per event, the field of the row's record that holds its element (see emitRepeat): in a row
 * whose when() content comes and goes, an element's position is only known at creation.
 *
 * The handlers of one event run as listeners on their elements would while the event bubbles: every handler
 * whose element the target is in, the innermost first and the row's own last. A key modifier skips its own
 * handler only, and `.prevent` runs once the key has passed. (`.stop` is never here: see needsOwnListener.)
 * A handler that no other can follow, because no later one is on its element or around it, ends the listener.
 */
const buildDelegatedListenerStatements = (
  delegatedByType: Map<string, DelegatedEvent[]>,
  containerVar: string,
  rowOf: string,
  itemName: string,
  indexVar: string,
  captured: ReadonlyMap<DelegatedEvent, string>,
): string[] => {
  const statements: string[] = [];

  for (const [eventName, events] of delegatedByType) {
    const finalBody = [`const _row = ${rowOf};`, `if (!_row) return;`, `const ${itemName} = _row.value;`];
    // A handler that reads the index reads the row's, which the list keeps
    if (events.some((evt) => expressionReferencesIdentifier(evt.handlerExpr, indexVar))) {
      finalBody.push(`const ${indexVar} = _row.i;`);
    }

    // Innermost first: a handler goes before the first one whose element its own is inside
    const ordered: DelegatedEvent[] = [];
    for (const evt of events) {
      const around = ordered.findIndex(
        (other) => other.path.length < evt.path.length && isWithin(other.path, evt.path),
      );
      if (around === -1) ordered.push(evt);
      else ordered.splice(around, 0, evt);
    }

    ordered.forEach((evt, at) => {
      const prevent = evt.modifiers.includes('prevent') ? ['_e.preventDefault()'] : [];
      const keyGuard = compileKeyGuard(keyModifiers(evt.modifiers));
      // Another handler follows this one when a later one is on its element or around it
      const followed = ordered.slice(at + 1).some((other) => isWithin(other.path, evt.path));
      const run = [...prevent, followed ? evt.handlerCall : evt.handlerExpr].join('; ');

      const element = captured.get(evt) ?? pathToSiblingNav('el', evt.path);
      const inElement = evt.path.length > 0 ? `_row.${element}.contains(_e.target)` : undefined;

      if (followed) {
        const when = [...(inElement ? [inElement] : []), ...(keyGuard ? [`!(${keyGuard})`] : [])].join(' && ');
        finalBody.push(when ? `if (${when}) { ${run}; }` : `${run};`);
        return;
      }
      const last = [...(keyGuard ? [`if (${keyGuard}) return`] : []), run].join('; ');
      finalBody.push(inElement ? `if (${inElement}) { ${last}; return; }` : `${last};`);
    });

    statements.push(`${containerVar}.addEventListener('${eventName}', (_e) => { ${finalBody.join(' ')} });`);
  }

  return statements;
};

// ============================================================================
// Key Map & Code Generation
// ============================================================================

/**
 * Compile key modifier names into a JS guard expression.
 * Returns `null` if no valid key modifiers are present.
 *
 * The guard uses `&&` so that the early-return fires only when the pressed
 * key matches **none** of the listed keys.  With `||` the condition was a
 * tautology (always true) whenever more than one key was listed.
 *
 * @example compileKeyGuard(['enter', 'tab']) => "_e.key !== 'Enter' && _e.key !== 'Tab'"
 */
const compileKeyGuard = (modifiers: string[]): string | null => {
  const checks = modifiers
    .map((mod) => {
      const keys = KEY_MODIFIERS[mod];
      if (!keys) return null;
      return keys.length === 1 ? `_e.key !== '${keys[0]}'` : `!${JSON.stringify(keys)}.includes(_e.key)`;
    })
    .filter(Boolean);
  return checks.length > 0 ? checks.join(' && ') : null;
};

/** The variable that holds a bound node in compiled code: `_b3` for the binding id `b3`. */
const nodeVar = (id: string): string => `_${id}`;

/**
 * The DOM write of a simple binding, writing `value`: a camel-cased style property (a custom
 * property, which has no camel-cased name, through setProperty), an attribute, or, for text
 * bindings, the binding's text node (the one after its marker comment).
 */
const simpleWrite = (binding: SimpleBinding, value: string): string => {
  const elRef = nodeVar(binding.id);
  if (binding.type === 'style' && binding.property!.startsWith('--'))
    return `${elRef}.style.setProperty('${binding.property}', ${value})`;
  if (binding.type === 'style') return `${elRef}.style.${toCamelCase(binding.property!)} = ${value}`;
  if (binding.type === 'attr') return attributeWrite(elRef, binding, value);
  return `${elRef}.data = ${value} ?? ''`;
};

/** The DOM write of an expression binding, as a function of the value expression. */
const expressionWrite = (binding: ExpressionBinding): ((value: string) => string) => {
  const node = nodeVar(binding.id);
  if (binding.type === 'text') return (v) => `${node}.data = (${v}) ?? ''`;
  if (binding.type === 'attr') return (v) => attributeWrite(node, binding, v);
  return (v) => `${node}.style.setProperty('${binding.property}', ${v})`;
};

/**
 * Whether the static template holds a simple binding's first value where the binding writes it: as its text, or
 * as an attribute that stays in the markup (one written as a property is taken out, except `class`).
 */
const isInTemplate = (binding: SimpleBinding): boolean =>
  binding.type === 'text' ||
  (binding.type === 'attr' &&
    !binding.property?.startsWith('class:') &&
    (!binding.domProperty || binding.domProperty === 'className'));

/**
 * Group simple bindings by their signal name for consolidated subscriptions
 */
const groupBindingsBySignal = (bindings: SimpleBinding[]): Map<string, SimpleBinding[]> => {
  const groups = new Map<string, SimpleBinding[]>();
  for (const binding of bindings) {
    const existing = groups.get(binding.signalName) || [];
    existing.push(binding);
    groups.set(binding.signalName, existing);
  }
  return groups;
};

/**
 * Expression bindings that stand next to each other and read the same signals, together: one function writes them,
 * with one subscription to each signal. Only neighbours, so the first writes keep the order of the template. One that
 * is followed as it runs (TRACKED) is alone, as what it reads is its own.
 */
const groupNeighbours = (bindings: readonly ExpressionBinding[]): ExpressionBinding[][] => {
  const groups: ExpressionBinding[][] = [];
  const reads = (binding: ExpressionBinding): string => [...binding.signalNames].sort().join();
  for (const binding of bindings) {
    const last = groups.at(-1);
    if (last && reads(last[0]!) === reads(binding) && !binding.signalNames.includes(TRACKED)) last.push(binding);
    else groups.push([binding]);
  }
  return groups;
};

/**
 * Generate a consolidated subscription for multiple bindings of the same signal
 */
const generateConsolidatedSubscription = (signalName: string, bindings: SimpleBinding[]): string => {
  if (bindings.length === 1) return `${signalName}.subscribe(v => { ${simpleWrite(bindings[0]!, 'v')}; }, true)`;
  const updates = bindings.map((b) => `      ${simpleWrite(b, 'v')};`).join('\n');
  return `${signalName}.subscribe(v => {\n${updates}\n    }, true)`;
};

/**
 * Turn an event attribute's expression into the listener to register. Functions (arrow
 * functions and function expressions) and plain references are passed through (they receive
 * the event); any other expression, such as the call `navigate('/x')`, is wrapped so it runs
 * on the event, not at bind time; modifiers add their guards around the call.
 */
const compileEventHandler = (evt: EventBinding): string => {
  const handlerCode = evt.handlerExpression;
  const isFunction = isFunctionExpressionText(handlerCode);
  const isSimpleRef = /^[a-zA-Z_$][a-zA-Z0-9_$.]*$/.test(handlerCode.trim());
  const isFnCall = !isFunction && !isSimpleRef;
  const { modifiers } = evt;
  const wrapped =
    modifiers.some((m) => m === 'prevent' || m === 'stop' || m === 'self') || keyModifiers(modifiers).length > 0;
  if (wrapped) return listenerWithModifiers(evt.eventName, modifiers, isFnCall ? handlerCode : `(${handlerCode})(_e)`);
  return (isFnCall ? `() => { ${handlerCode}; }` : handlerCode) + listenerOptions(modifiers);
};

/**
 * The listener of an event attribute with modifiers, and its options, for `addEventListener(type, …)`: `call`
 * runs on the event once the guards pass (`.self`, the keys), after `.prevent` and `.stop`. `.once` is the
 * listener option, unless a guard can skip the event: then the listener removes itself when the guards pass,
 * so the handler runs on the first event they let through.
 */
const listenerWithModifiers = (eventName: string, modifiers: readonly string[], call: string): string => {
  const guards: string[] = [];
  if (modifiers.includes('self')) guards.push('if (_e.target !== _e.currentTarget) return');
  const keyGuard = compileKeyGuard(keyModifiers(modifiers));
  if (keyGuard) guards.push(`if (${keyGuard}) return`);
  const onceByHand = modifiers.includes('once') && guards.length > 0;
  const body = [
    ...guards,
    ...(onceByHand
      ? [`this.removeEventListener('${eventName}', _once${modifiers.includes('capture') ? ', true' : ''})`]
      : []),
    ...(modifiers.includes('prevent') ? ['_e.preventDefault()'] : []),
    ...(modifiers.includes('stop') ? ['_e.stopPropagation()'] : []),
    call,
  ].join('; ');
  const options = listenerOptions(onceByHand ? modifiers.filter((m) => m !== 'once') : modifiers);
  return `${onceByHand ? 'function _once(_e)' : '(_e) =>'} { ${body}; }${options}`;
};

/** What a component's binding code is made from */
export interface BindingsInput {
  /** Its template, with its children's hosts in their places */
  part: TemplatePart;
  emit: EmitOptions;
  /** The children that each directive mounts, by the id of the directive's branch or list; under '' the template's own */
  mounts: ReadonlyMap<string, readonly ChildMount[]>;
  /** The children whose host element is in the template (see child-hosts.ts), by the ids of their placeholders */
  childHosts: ReadonlySet<string>;
  /**
   * An exported fragment: its code binds a copy of the template that is not in the page yet. It reaches the nodes it
   * binds, then puts the copy in its place (`_ctx.place()`), then binds
   */
  fragment?: boolean;
  /** The signals whose first value the template holds and which still hold it when this code runs (see held-signals.ts) */
  held?: ReadonlySet<string> | undefined;
  /** The template stands in an `<svg>` or a `<math>` */
  foreign?: ForeignRoot | undefined;
}

/**
 * Generate the body of the component's binding function (`__b`) and the static templates.
 * Child components are mounted where their anchor is: the top-level ones by the body itself,
 * the others by the directive that contains them. `helpers` holds every runtime helper the
 * generated code calls, so that the component imports exactly those.
 */
export const generateInitBindingsFunction = ({
  part,
  emit,
  mounts,
  childHosts,
  fragment = false,
  held = new Set(),
  foreign,
}: BindingsInput): GeneratedInitBindingsArtifact => {
  const lines: string[] = [];
  // The component template's elements, by position
  const top = componentScope(modelOf(part.template, foreign));
  const staticTemplates: string[] = []; // Collect static templates for repeat optimizations
  const helpers = new Set<RuntimeHelperName>();
  /** A runtime helper's name, recorded as used where the call to it is emitted. */
  const use = (helper: RuntimeHelperName): RuntimeHelperName => {
    helpers.add(helper);
    return helper;
  };

  // A child component, mounted where its placeholder was: into its host element when the host
  // is in the template (see child-hosts.ts), otherwise into a new host that replaces its anchor
  // comment. `setup` holds the statements, `cleanup` the expression that mounts it and returns its
  // destroy function; the host and the anchor are reached through `scope`. In a row, a child whose props
  // read the row's item or index is held in a variable (`_cd0`), and `update` is the statement that gives it
  // the props for the row's new item (see __rc). One whose props read an outer row's item follows that row's
  // signal (`follows`): its subscription is one more cleanup. One whose props spread a value that reads a
  // signal (`remounts`) is given its props again as that value changes (`respread`).
  //
  // A prop that is followed as it runs (`live`, see child-props.ts) is kept in a signal, written by a function
  // that is followed as it runs, before the child mounts and reads it.
  const liveProps = (
    live: readonly LiveProp[] | undefined,
    indent: string,
  ): { setup: string[]; cleanups: string[] } => {
    const setup: string[] = [];
    const cleanups: string[] = [];
    for (const { name, expression } of live ?? []) {
      const stop = name.replace('_lv', '_lt');
      setup.push(
        `${indent}const ${name} = ${use(BIND_FN.SIGNAL)}(), ${stop} = ${use(BIND_FN.TRACK)}(() => { ${name}(${expression}); });`,
      );
      cleanups.push(stop);
    }
    return { setup, cleanups };
  };
  // A held child (`child`, see __rc) whose props spread a value that reads a signal: the props are built again
  // by a function that is followed as it runs, into `signal`, and given to the child from there: the child
  // mounts again outside that function, which would follow what the child reads.
  const respread = (
    child: string,
    signal: string,
    props: string,
    indent: string,
  ): { setup: string; cleanups: string[] } => ({
    setup: `${indent}const ${signal} = ${use(BIND_FN.SIGNAL)}();`,
    cleanups: [
      `${use(BIND_FN.TRACK)}(() => { ${signal}(${props}); })`,
      `${signal}.subscribe(() => ${child}.u(${signal}()), true)`,
    ],
  });
  /** Mounts a child into `host`: `key` ends the names of its variables, and `hostSetup` makes the host */
  const mountInto = (
    child: ChildCall,
    host: string,
    key: string,
    indent: string,
    rep?: RepeatBlock,
    hostSetup: string[] = [],
  ): MountedChildren => {
    // In a row factory, whose parameters have the source's names (rowItemName), the props read the row's item, and
    // an outer row's, as written
    const props = rep ? inRow(rep, child.propsExpression) : child.propsExpression;
    const live = liveProps(child.live, indent);
    const setup = [...live.setup, ...hostSetup];
    const reads = rep && rowReads(rep, child.propsExpression);
    const follows = child.follows ?? [];
    if (!reads && follows.length === 0 && !child.remounts) {
      const mounted = `${child.componentName}.__f(${host}, ${props})`;
      return { setup, cleanups: [...live.cleanups, mounted], updates: [], readsIndex: false };
    }
    const name = `_cd${key}`;
    const update = `${name}.u(${props})`;
    setup.push(`${indent}const ${name} = ${use(BIND_FN.ROW_CHILD)}(${child.componentName}, ${host}, ${props});`);
    const spread = child.remounts ? respread(name, `_cp${key}`, props, indent) : undefined;
    if (spread) setup.push(spread.setup);
    return {
      setup,
      cleanups: [
        ...live.cleanups,
        `${name}.d`,
        ...follows.map((signal) => `${signal}.subscribe(() => ${update}, true)`),
        ...(spread?.cleanups ?? []),
      ],
      updates: reads ? [update] : [],
      readsIndex: !!reads?.index,
    };
  };
  const mountChild = (child: ChildMount, indent: string, scope: NavScope, rep?: RepeatBlock): MountedChildren => {
    const { anchorId, index } = child;
    const anchor = () => scope.at(`${anchorId}.`, `_cma${index}`);
    // An imported fragment: its nodes go before its placeholder
    if (child.fragment) {
      const mounted = `${use(BIND_FN.MOUNT_FRAGMENT)}(${anchor()}, ${child.componentName})`;
      return { setup: [], cleanups: [mounted], updates: [], readsIndex: false };
    }
    const varName = `_cm${index}`;
    if (childHosts.has(anchorId)) return mountInto(child, scope.at(anchorId, varName), `${index}`, indent, rep);
    return mountInto(child, varName, `${index}`, indent, rep, [
      `${indent}const ${varName} = document.createElement('${hostTag(emit.selector(child.selector))}');`,
      `${indent}${anchor()}.replaceWith(${varName});`,
    ]);
  };
  /** The children in one template (the component's, a branch's or a row's), mounted by its code */
  const mountChildren = (id: string, indent: string, scope: NavScope, rep?: RepeatBlock): MountedChildren => {
    const all: MountedChildren = { setup: [], cleanups: [], updates: [], readsIndex: false };
    for (const mount of mounts.get(id) ?? []) {
      const child = mountChild(mount, indent, scope, rep);
      all.setup.push(...child.setup);
      all.cleanups.push(...child.cleanups);
      all.updates.push(...child.updates);
      all.readsIndex ||= child.readsIndex;
    }
    return all;
  };

  const buildEventListenerStatements = (events: EventBinding[], scope: NavScope): string[] =>
    events.map((evt) => {
      const el = scope.at(evt.elementId, nodeVar(evt.elementId));
      return evt.ref
        ? `${evt.handlerExpression}.el = ${el};`
        : `${el}.addEventListener('${evt.eventName}', ${compileEventHandler(evt)});`;
    });

  /**
   * The call that binds one branch of a when() between two anchors (`range`), shown while `condition` is true:
   * that is asked again when one of `signals` changes. Its content's initializer is the same at every level, in a
   * row too.
   */
  const branchCall = (
    range: string,
    signals: string,
    condition: string,
    part: TemplatePart,
    foreign: ForeignRoot | undefined,
  ): string => {
    const bind = generateNestedInitializer(part, foreign);
    // A signal is a function that gives its value: a condition that only reads one is the signal
    const shown = condition === `${signals}()` ? signals : `() => ${condition}`;
    return `${use(BIND_FN.IF)}(${range}, [${signals}], ${shown}, \`${markupIn(part.template, foreign)}\`, ${bind})`;
  };

  // A condition that is followed as it runs (TRACKED): a signal holds its value, written by a tracked
  // function, and `calls` bind their branches on that signal, `_tv`. One cleanup ends them all.
  const trackedWhen = (condition: string, calls: string[]): string =>
    `((_tv) => { const _te = [${use(BIND_FN.TRACK)}(() => { _tv(!!(${condition})); }), ${calls.join(', ')}]; ` +
    `return () => { for (const _end of _te) _end(); }; })(${use(BIND_FN.SIGNAL)}())`;

  /** The calls that bind a when()'s branches, one or two: each gives its cleanup. The anchors are reached through `scope` */
  const whenCalls = (block: ConditionalBlock | WhenElseBlock, scope: NavScope): string[] => {
    const { then, foreign, jsExpression, signalNames } = block;
    const tracked = signalNames.includes(TRACKED);
    const signals = tracked ? '_tv' : signalNames.join(', ');
    const condition = tracked ? '_tv()' : jsExpression;
    const anchor = (mark: string, letter: string): string => scope.at(`${then.id}${mark}`, `_w${letter}_${then.id}`);
    const calls: string[] = [];
    if ('else' in block) {
      // Three anchors: one branch between the first two, the other between the last two
      const [start, middle, end] = [anchor('(', 's'), anchor('|', 'm'), anchor(')', 'e')];
      const not = tracked ? `!${condition}` : `!(${condition})`;
      calls.push(branchCall(`${start}, ${middle}`, signals, condition, then, foreign));
      calls.push(branchCall(`${middle}, ${end}`, signals, not, block.else, foreign));
    } else {
      calls.push(branchCall(`${anchor('(', 's')}, ${anchor(')', 'e')}`, signals, condition, then, foreign));
    }
    return tracked ? [trackedWhen(jsExpression, calls)] : calls;
  };

  /** The variables of a list: its anchor, its rows, the function that shows items as them, and its row's element to clone */
  const listVars = ({ id }: RepeatBlock) => ({
    anchorVar: `_a_${id}`,
    rowsVar: `_rs_${id}`,
    showVar: `_sh_${id}`,
    rowVar: `_tc_${id}`,
  });

  // A list's source, after its rows: the element of an empty list, the items shown for the first time, one
  // subscription per source signal into `cleanups`, and the end of what the rows own (`rowsOwn`).
  const emitListSource = (rep: RepeatBlock, lines: string[], cleanups: string, rowsOwn: boolean): void => {
    const { anchorVar, rowsVar, showVar } = listVars(rep);
    let show = showVar;
    if (rep.emptyTemplate) {
      show = `_se_${rep.id}`;
      const empty = `${templateCall(rep.emptyTemplate, rep.foreign, use)}.content.firstElementChild`;
      lines.push(`    const ${show} = ${use(BIND_FN.EMPTY)}(${anchorVar}, () => ${empty}, ${showVar});`);
    }
    let source = rep.itemsExpression;
    let signals = buildRepeatSubscriptionSources(rep);
    // A list whose source is followed as it runs (TRACKED): a signal holds it, written by a tracked function.
    // It starts empty, which is what the list shows when the function's first run throws.
    if (rep.signalNames.includes(TRACKED)) {
      const itemsVar = `_items_${rep.id}`;
      lines.push(
        `    const ${itemsVar} = ${use(BIND_FN.SIGNAL)}([]);`,
        `    ${cleanups}.push(${use(BIND_FN.TRACK)}(() => { ${itemsVar}(${source}); }));`,
      );
      source = `${itemsVar}()`;
      signals = [itemsVar];
    }
    // A signal's own value is what it gives those that follow it; any other source is read again
    let follow = show;
    if (signals.length !== 1 || extractRepeatSourceExpression(source) !== signals[0]) {
      follow = `_up_${rep.id}`;
      lines.push(`    const ${follow} = () => ${show}(${source});`, `    ${follow}();`);
    } else lines.push(`    ${show}(${source});`);
    for (const signal of signals) lines.push(`    ${cleanups}.push(${signal}.subscribe(${follow}, true));`);
    // When the scope ends (destroy, a branch hiding, a row going), what the rows own ends with it
    if (rowsOwn) lines.push(`    ${cleanups}.push(() => ${use(BIND_FN.END_ROWS)}(${rowsVar}));`);
  };

  // A row's bindings to component signals: navigation to each bound element (`_sN`), the first
  // writes, and one subscription per signal into the row's `_cleanups`. Attribute and style bindings
  // are reached by element path from `_el`; a text binding's text node (`_stN`) through the row's
  // scope, which declares it in its head.
  const emitRowSignalBindings = (
    { signalElementBindings, signalCommentBindings }: StaticTemplateInfo,
    nodes: NavScope,
  ): { nav: string[]; fill: string[]; subscriptions: string[] } => {
    const nav: string[] = [];
    const fill: string[] = [];
    const subscriptions: string[] = [];
    const bind = (binding: SimpleBinding, writeOf: (value: string) => string) => {
      const write = writeOf(binding.expression ?? `${binding.signalName}()`);
      // Followed as it runs (TRACKED): the function is an effect's, whose first run is the first write
      if (binding.signalNames?.includes(TRACKED)) {
        subscriptions.push(`_cleanups.push(${use(BIND_FN.TRACK)}(() => { ${write}; }))`);
        return;
      }
      fill.push(write);
      for (const s of binding.signalNames ?? [binding.signalName]) {
        subscriptions.push(`_cleanups.push(${s}.subscribe(() => { ${write}; }, true))`);
      }
    };
    signalElementBindings.forEach((binding, i) => {
      const element = `_s${i}`;
      nav.push(`const ${element} = ${pathToSiblingNav('_el', binding.path)}`);
      bind(binding, (value) =>
        binding.type === 'attr'
          ? attributeWrite(element, binding, value)
          : `${element}.style.setProperty('${binding.property}', ${value})`,
      );
    });
    signalCommentBindings.forEach((binding, i) => {
      const text = nodes.text(binding.id, `_st${i}`);
      bind(binding, (value) => `${text}.data = (${value}) ?? ''`);
    });
    return { nav, fill, subscriptions };
  };

  // One repeat() list: the anchor lookup, the row template, the row factory and the
  // subscriptions, written as statements into `lines`. `scope` reaches the list's anchor, and what
  // ends with the list goes into `cleanups`: the component's or the branch's, or for a list inside a
  // row that row's `_cleanups`. A row factory is a function of its own, and its item has the source's
  // name, so an inner list's `_el`, item and guards shadow the outer row's, as the source's scoping does.
  /**
   * A list inside a row can be given `hoist`: the statements that are the same for every outer row (its
   * template's root, its bind and update functions, its batch helper) go there, before the outer row's
   * factory, when none of the list's bindings or handlers reads the outer row (`outerNames`).
   */
  const emitRepeat = (
    rep: RepeatBlock,
    lines: string[],
    scope: NavScope,
    cleanups = CLEANUPS,
    hoist?: { lines: string[]; outerNames: string[] },
  ): void => {
    const { anchorVar, rowsVar, showVar, rowVar } = listVars(rep);
    const indexVar = rep.indexVar || '_idx';
    const itemName = rowItemName(rep);
    /** Statements of the row, one to a line, and several on one line */
    const inRowCode = (statements: readonly string[]): void =>
      void lines.push(...statements.map((statement) => `        ${statement};`));
    const onOneLine = (statements: readonly string[]): void =>
      statements.length > 0 ? inRowCode([statements.join('; ')]) : undefined;
    /** Whether a row's update (`parts`) calls the row's item: the row then follows the item (see rowUpdate). */
    const followsItem = (parts: string[]): boolean => codeCalls(parts, itemName);
    // What a signal of the row holds. `<item>$v` holds the value of an item that is a signal: writing it calls
    // the item, so the row follows the item (see rowUpdate)
    const rowSignalValue = (v: string): string =>
      v === `${rep.itemVar}$` ? itemName : v === `${rep.itemVar}$v` ? `${itemName}()` : indexVar;
    const rowSignals = rep.rowSignalVars.map((v) => `const ${v} = ${use(BIND_FN.SIGNAL)}(${rowSignalValue(v)})`);
    const rowSignalUpdates = rep.rowSignalVars.map((v) => `${v}(${rowSignalValue(v)})`);
    const readsIndexSignal = rep.rowSignalVars.includes(`${indexVar}$`);
    /**
     * The row's update function, of the row's new item (and index, with `usesIndex`), running `parts`. The code
     * the row keeps after it is created (`kept`: its listeners, subscriptions and directives) reads the row's
     * item and index as they are now: when it reads them, the update first assigns the new ones to the
     * factory's variables (and to `copy`, the item's copy under the source's name), and `parts` read those.
     *
     * A row whose `parts` call the item (`row().name`: the item is a signal, the Signal<Signal<T>[]> pattern)
     * follows it: what the row shows is written again when the item is written, not only when the list gives
     * the row another item. `follow.lines` declare `parts` as the function `_follow` and subscribe it to the
     * item, `follow.cleanup` unsubscribes, and the update moves the subscription to the item the row is given.
     * An item that is called and has no `subscribe` (a function) is read when the row is updated, as before.
     */
    const rowUpdate = (
      parts: string[],
      usesIndex: boolean,
      kept: string[],
      copy?: string,
    ): { update: string; keeps: boolean; follow?: { lines: string[]; cleanup: string } } => {
      const follows = followsItem(parts);
      const followLines = follows
        ? [`const _follow = () => { ${parts.join('; ')}; };`, `let _unfollow = ${itemName}.subscribe?.(_follow, true);`]
        : [];
      const keepsItem = !!copy || follows || codeReferences(kept, itemName);
      const keepsIndex = usesIndex && codeReferences([...kept, ...followLines], indexVar);
      if (!keepsItem && !keepsIndex) {
        const update = parts.length
          ? `(${itemName}${usesIndex ? `, ${indexVar}` : ''}) => { ${parts.join('; ')}; }`
          : '() => {}';
        return { update, keeps: false };
      }
      const head = [
        keepsItem ? `${itemName} = _it` : `const ${itemName} = _it`,
        ...(usesIndex ? [keepsIndex ? `${indexVar} = _ix` : `const ${indexVar} = _ix`] : []),
        ...(copy ? [`${copy} = ${itemName}`] : []),
      ];
      const params = `(_it${usesIndex ? ', _ix' : ''})`;
      if (!follows) return { update: `${params} => { ${[...head, ...parts].join('; ')}; }`, keeps: true };
      const move = `if (${itemName} !== _it) { _unfollow?.(); _unfollow = _it.subscribe?.(_follow, true); }`;
      return {
        update: `${params} => { ${move} ${[...head, '_follow()'].join('; ')}; }`,
        keeps: true,
        follow: { lines: followLines, cleanup: '() => _unfollow?.()' },
      };
    };

    // The list's anchor comment, reached through the scope, which declares it in its head
    scope.at(`${rep.id}.`, anchorVar);
    /** The fields that every row's record has, before its own */
    const recordHead = (key: ListKey, usesIndex: boolean): string =>
      `el: _el, value: ${itemName}, key: ${key.of}${usesIndex ? `, i: ${indexVar}` : ''}`;
    /** The list, whose rows `create` makes */
    const listCall = (create: string, key: ListKey, usesIndex: boolean): string =>
      `    const ${rowsVar} = [], ${showVar} = ${use(BIND_FN.LIST)}(${rowsVar}, ${anchorVar}, ${create}, ${key.arg}${usesIndex ? ', true' : ''});`;
    /** A row that writes nothing itself: `element` makes its element, and `children` are mounted in it */
    const emitPlainRow = (element: string, head: readonly string[], children: MountedChildren): void => {
      const usesIndex = children.readsIndex || readsIndexSignal;
      const key = listKey(rep, usesIndex, emit, itemName, indexVar);
      const createVar = `_new_${rep.id}`;
      lines.push(
        ...key.setup.map((line) => `    ${line}`),
        `    const ${createVar} = (${itemName}, ${indexVar}, _ref) => {`,
        `        const _el = ${element};`,
        ...head,
      );
      inRowCode([PLACE_ROW, ...rowSignals]);
      lines.push(...children.setup);
      const { update, follow } = rowUpdate([...children.updates, ...rowSignalUpdates], usesIndex, children.cleanups);
      lines.push(...(follow?.lines ?? []).map((line) => `        ${line}`));
      const rowCleanups = [...children.cleanups, ...(follow ? [follow.cleanup] : [])];
      const owned = rowCleanups.length > 0 ? `, cleanups: [${rowCleanups.join(', ')}]` : '';
      lines.push(
        `        return { ${recordHead(key, usesIndex)}, update: ${update}${owned} };`,
        `    };`,
        listCall(`${use(BIND_FN.EACH_ROW)}(${createVar})`, key, usesIndex),
      );
      emitListSource(rep, lines, cleanups, rowCleanups.length > 0);
    };

    // A row that is a child component call (`(item) => Card({ item })`) has no markup of its
    // own: each row mounts the component into a host element.
    if (rep.componentRow) {
      emitPlainRow(`document.createElement('div')`, [], mountInto(rep.componentRow, '_el', '', '        ', rep));
      return;
    }

    const staticInfo = generateStaticRepeatTemplate(rep);
    // The row's text nodes, directive and list anchors and child hosts, reached from `_el` by
    // path in the row template as emitted. Every one is declared (the scope's head)
    // before the row's first write.
    const rowModel = modelOf(staticInfo.staticHtml, rep.foreign);
    const rowScope = createScope(rowModel, '        ', [{ node: rowModel.roots[0]!, expr: '_el', cost: 2 }]);
    const templateId = `__tpl_${rep.id}`;
    staticTemplates.push(`  const ${templateId} = ${templateCall(staticInfo.staticHtml, rep.foreign, use)};`);
    const rowLine = lines.length;
    lines.push(`    const ${rowVar} = ${templateId}.content.firstElementChild;`);

    // What a row shows and hides, and its own lists
    const hasRanges = rep.conditionals.length > 0 || rep.whenElse.length > 0 || rep.repeats.length > 0;
    if (!hasRanges && rep.itemBindings.length + rep.signalBindings.length + rep.itemEvents.length === 0) {
      const children = mountChildren(rep.id, '        ', rowScope, rep);
      emitPlainRow(`${rowVar}.cloneNode(true)`, rowScope.head, children);
      return;
    }

    // Navigation to each element the item is written to: from the one before it where its path starts there
    // (_e0 = _el.firstElementChild, _e1 = _e0.nextElementSibling), which saves the steps to it in every row
    const navExprs = staticInfo.elementBindings.map(({ path }) => pathToSiblingNav('_el', path));
    const elementVars = navExprs.map((expr, j) => (expr === '_el' ? expr : `_e${j}`));
    const navStatements = navExprs.flatMap((expr, j) => {
      if (expr === '_el') return [];
      const from = navExprs.findLastIndex((other, i) => i < j && expr.startsWith(`${other}.`));
      return [`const _e${j} = ${from === -1 ? expr : `${elementVars[from]}${expr.slice(navExprs[from]!.length)}`}`];
    });
    /** The variable that holds the element at a path, by the path */
    const navVars = new Map(staticInfo.elementBindings.map(({ path }, i) => [path.join(), elementVars[i]!]));
    navVars.set('', '_el');

    // Fill statements. Every write is redundancy-guarded: the row keeps the last value written per
    // binding and skips writes that would not change the DOM (see guardedWrite).
    // A binding of the key alone (`${item.id}`, keyed by `id`) is written once: a row is given items of its key.
    const keyProp = rep.trackByFn ? keyProperty(rep.trackByFn) : null;
    // (A `value` keeps the usual path, which writes it after its limits.)
    const isKey = ({ expression, property }: ItemBinding): boolean =>
      keyProp !== null && property !== 'value' && expression.trim() === `${rep.itemVar}.${keyProp}`;
    const guardVars: string[] = [];
    const nextGuard = (): string => {
      guardVars.push(`_p${guardVars.length}`);
      return guardVars[guardVars.length - 1]!;
    };
    const fillStatements: string[] = [];
    // The same writes for lean rows, which declare no text node variable: theirs is a field of the record
    const leanFillStatements: string[] = [];
    // The writes of a `value` whose limits read signals: they come after those (see isLimit)
    const lateFillStatements: string[] = [];
    const lateUpdateStatements: string[] = [];
    const limitedPaths = new Set(
      [...staticInfo.signalElementBindings, ...staticInfo.mixedBindings]
        .filter((b) => isLimit(b.property))
        .map((b) => b.path.join()),
    );
    const updateStatements: string[] = [];
    // Lean rows keep guard state on the managed record and share one update function;
    // these are the same updates written against the record, plus the record's fields.
    const leanUpdateStatements: string[] = [];
    const leanCommentUpdateStatements: string[] = [];
    const textVars: string[] = [];
    const commentVars: string[] = [];
    staticInfo.elementBindings.forEach(({ path, bindings }, i) => {
      const element = elementVars[i]!;
      for (const binding of bindings) {
        const expr = inRow(rep, binding.expression);
        if (isKey(binding)) {
          const fill =
            binding.type === 'text' ? `${element}.textContent = ${expr} ?? ''` : attributeWrite(element, binding, expr);
          fillStatements.push(fill);
          leanFillStatements.push(fill);
          continue;
        }
        const guard = nextGuard();
        if (binding.type === 'text') {
          // Sole-content text bindings: the element is empty in the static template and the
          // fill writes textContent, the cheapest way to create the Text node. The first
          // guarded update resolves that node lazily (`??=`) and every update writes its
          // nodeValue: a string store on an existing node instead of textContent discarding
          // the child and allocating a new one per write. Rows that never update never pay
          // the read; an empty value leaves no node, so the update falls back to textContent
          // and resolves again next time.
          const textVar = `_t${textVars.length}`;
          textVars.push(textVar);
          const textUpdate = (g: string, t: string, target: string): string =>
            `if (${g} !== (${g} = ${expr})) (${t} ??= ${target}.firstChild) ? (${t}.nodeValue = ${g} ?? '') : (${target}.textContent = ${g} ?? '')`;
          const fill = `${element}.textContent = (${guard} = ${expr}) ?? ''`;
          fillStatements.push(`${fill}; let ${textVar}`);
          leanFillStatements.push(fill);
          updateStatements.push(textUpdate(guard, textVar, element));
          // The shared update navigates only when a binding actually changes, and the text
          // node cache on the record makes that a one-time cost per row
          leanUpdateStatements.push(textUpdate(recordField(guard), recordField(textVar), navExprs[i]!));
          continue;
        }
        const written = (target: string, updateGuard?: string): GuardedWrite =>
          guardedWrite(guard, (v) => attributeWrite(target, binding, v), expr, binding.staticValue, updateGuard);
        const { fill, update } = written(element);
        const late = binding.property === 'value' && limitedPaths.has(path.join());
        (late ? lateFillStatements : fillStatements).push(fill);
        leanFillStatements.push(fill);
        (late ? lateUpdateStatements : updateStatements).push(update);
        leanUpdateStatements.push(written(navExprs[i]!, recordField(guard)).update);
      }
    });

    // Texts of the item beside other content, each at its marker
    const commentFillStatements: string[] = [];
    const commentUpdateStatements: string[] = [];
    // A text that reads a signal of the component beside the item follows that signal too
    const commentSubscriptions: string[] = [];
    for (const binding of rep.itemBindings) {
      if (binding.textBindingMode !== 'commentMarker') continue;
      const expr = inRow(rep, binding.expression);
      // The text node after the marker, reached by path once per row; fill and update write to it
      if (isKey(binding)) {
        commentFillStatements.push(
          `${rowScope.text(binding.elementId, `_ck${commentFillStatements.length}`)}.data = ${expr} ?? ''`,
        );
        continue;
      }
      const textVar = rowScope.text(binding.elementId, `_c${commentVars.length}`);
      commentVars.push(textVar);
      const guard = nextGuard();
      const written = (target: string, updateGuard?: string): GuardedWrite =>
        guardedWrite(guard, (v) => `${target}.data = (${v}) ?? ''`, expr, undefined, updateGuard);
      const { fill, update } = written(textVar);
      commentFillStatements.push(fill);
      commentUpdateStatements.push(update);
      for (const signal of binding.outerSignalNames ?? []) {
        commentSubscriptions.push(`_cleanups.push(${signal}.subscribe(() => { ${update}; }, true))`);
      }
      leanCommentUpdateStatements.push(written(recordField(textVar), recordField(guard)).update);
    }

    const {
      nav: signalNavStatements,
      fill: signalFillStatements,
      subscriptions: signalSubscriptions,
    } = emitRowSignalBindings(staticInfo, rowScope);
    signalSubscriptions.push(...commentSubscriptions);

    // The bindings that read the item and signals of the component
    const mixedNavStatements: string[] = [];
    const mixedFillStatements: string[] = [];
    const mixedUpdateStatements: string[] = [];
    // Selection bindings are lifted out of the row: one subscription per list (emitted after
    // its rows' array) instead of one per row
    const selectionSubscriptions: string[] = [];
    // In a row whose when() content or inner list rows come and go, positions are only
    // known when the row is created: selection bindings, which a list-level subscription reaches
    // later by position, stay per row there
    const selectionKey = hasRanges ? null : keyProp;
    staticInfo.mixedBindings.forEach((binding, i) => {
      const { path, outerSignalNames = [] } = binding;
      let element = navVars.get(path.join());
      if (!element) {
        element = `_m${i}`;
        mixedNavStatements.push(`const ${element} = ${pathToSiblingNav('_el', path)}`);
      }
      const expr = inRow(rep, binding.expression);
      const isText = binding.type === 'text';
      const write = (v: string) =>
        isText ? `${element}.textContent = (${v}) ?? ''` : attributeWrite(element, binding, v);
      const selection = isText ? null : matchSelectionBinding(expr, outerSignalNames, selectionKey, itemName);
      if (selection) {
        // Filled on creation, so that a row made while it is selected starts in the right state; every later
        // change is the list's one subscription's, and an item cannot change the value, as the row's key stays
        const { signalName, onValue, offValue } = selection;
        const isOff = binding.staticValue === '' && offValue.length === 2;
        mixedFillStatements.push(
          isOff ? `if (${signalName}() === ${itemName}.${keyProp}) ${write(onValue)}` : write(expr),
        );
        const change = attributeWrite(pathToSiblingNav('_el', path), binding, `_on ? ${onValue} : ${offValue}`);
        selectionSubscriptions.push(
          `${cleanups}.push(${use(BIND_FN.SELECT)}(${rowsVar}, ${signalName}, (_el, _on) => { ${change}; }));`,
        );
        return;
      }
      const { fill, update } = guardedWrite(nextGuard(), write, expr, binding.staticValue);
      mixedFillStatements.push(fill);
      mixedUpdateStatements.push(update);
      // Per-item subscription: re-evaluate the expression when an outer signal changes.
      // The row's item is captured by the row factory's closure: the per-row value. The guard
      // means a signal change that leaves this row's value alone costs no DOM write.
      for (const signal of outerSignalNames) {
        signalSubscriptions.push(`_cleanups.push(${signal}.subscribe(() => { ${update}; }, true))`);
      }
    });

    const events = rowEvents(rep, staticInfo.eventPaths);
    const delegated = [...events.delegated.values()].flat();
    // The record of a row with ranges keeps each delegated element (`eN`, set at creation),
    // because the delegated listener cannot find it by position later
    const capturedEvents = new Map(
      hasRanges ? delegated.filter(({ path }) => path.length > 0).map((evt, i) => [evt, `e${i}`]) : [],
    );
    // Emitted after the list
    const containerVar = `_ct_${rep.id}`;
    const delegatedListenerStatements =
      delegated.length === 0
        ? []
        : [
            `const ${containerVar} = ${anchorVar}.parentNode;`,
            ...buildDelegatedListenerStatements(
              events.delegated,
              containerVar,
              `${use(BIND_FN.ROW_OF)}(${rowsVar}, ${containerVar}, _e.target)`,
              itemName,
              indexVar,
              capturedEvents,
            ),
          ];
    const delegatedReadsIndex = delegated.some((evt) => expressionReferencesIdentifier(evt.handlerExpr, indexVar));

    // The listeners of the row's own elements
    const eventNavStatements: string[] = [];
    const eventAddStatements = events.own.map(({ eventName, modifiers, path, handlerExpr }) => {
      const place = path.join();
      let element = navVars.get(place);
      if (!element) {
        element = `_ev${eventNavStatements.length}`;
        navVars.set(place, element);
        eventNavStatements.push(`const ${element} = ${pathToSiblingNav('_el', path)}`);
      }
      return `${element}.addEventListener('${eventName}', ${listenerWithModifiers(eventName, modifiers, handlerExpr)})`;
    });

    const children = mountChildren(rep.id, '        ', rowScope, rep);
    const updateParts = [
      ...updateStatements,
      ...commentUpdateStatements,
      ...mixedUpdateStatements,
      ...lateUpdateStatements,
      // Children whose props read the row get the props for its new item
      ...children.updates,
      ...rowSignalUpdates,
    ];
    // A list whose bindings read the index has the rows that move refreshed
    const usesIndex =
      readsIndexSignal ||
      children.readsIndex ||
      delegatedReadsIndex ||
      rep.itemEvents.some((e) => expressionReferencesIdentifier(e.handlerExpression, indexVar)) ||
      (!!rep.indexVar && rep.itemBindings.some((b) => expressionReferencesIdentifier(b.expression, rep.indexVar!)));

    // A row that follows its item (see rowUpdate) has that subscription to end
    const needsCleanups =
      signalSubscriptions.length > 0 || hasRanges || children.cleanups.length > 0 || followsItem(updateParts);

    // Rows that need no cleanups (no per-row subscriptions, nested directives or child mounts)
    // are bound by a function of their element, so that they can be cloned several at a time (__batchRows);
    // any other row is made by a function that clones it, binds it and puts it in the page.
    const batchRows = !needsCleanups;
    const key = listKey(rep, usesIndex, emit, itemName, indexVar);
    // Statements hoisted out of nested lists go before this row's factory
    const factoryStart = lines.length;
    const hoisted: string[] = [];
    // Rows with no cleanups inside a list inside a row, reading nothing of the outer row: the bind and
    // update functions, the template root and the batch helper are created once for every outer row
    const hoistRows =
      !!hoist &&
      batchRows &&
      !hoist.outerNames.some(
        (name) =>
          (!!rep.trackByFn && expressionReferencesIdentifier(rep.trackByFn, name)) ||
          rep.itemBindings.some((b) => expressionReferencesIdentifier(b.expression, name)) ||
          rep.itemEvents.some((e) => expressionReferencesIdentifier(e.handlerExpression, name)),
      );
    lines.push(...key.setup.map((line) => `    ${line}`));
    const makeVar = `${batchRows ? '_bind' : '_new'}_${rep.id}`;
    if (batchRows) {
      lines.push(`    const ${makeVar} = (_el, ${itemName}, ${indexVar}) => {`);
    } else {
      lines.push(
        `    const ${makeVar} = (${itemName}, ${indexVar}, _ref) => {`,
        `        const _el = ${rowVar}.cloneNode(true);`,
      );
    }
    inRowCode([
      ...[...capturedEvents].map(([evt, field]) => `const _d${field} = ${pathToSiblingNav('_el', evt.path)}`),
      ...rowSignals,
      ...navStatements,
    ]);
    // The row's directives: the row reaches each one's anchors from `_el`. A directive that shows changes the row,
    // so they are declared with the rest. Their content is bound by the branch initializer, as at component level.
    const directiveCalls = [
      ...[...rep.conditionals, ...rep.whenElse].flatMap((block) => whenCalls(block, rowScope)),
    ].map((call) => `        _cleanups.push(${call});`);
    // A list inside the row is generated like any other list, its unsubscribes in the row's
    // cleanups
    const outerNames = [rep.itemVar, itemName, ...(rep.indexVar ? [rep.indexVar] : []), ...rep.rowSignalVars];
    for (const inner of rep.repeats) {
      const listLines: string[] = [];
      emitRepeat(inner, listLines, rowScope, '_cleanups', { lines: hoisted, outerNames });
      directiveCalls.push(...listLines.map((line) => `    ${line}`));
    }
    // The directives read the item and index through the row signals, except where they read the
    // item variable itself: a child's props, and an item that is a signal (`row()`, the
    // Signal<Signal<T>[]> pattern). That is the row factory's parameter, unless the source's name
    // is one the compiler keeps for itself (rowItemName): then it is declared under that name.
    const copy = rep.itemVar !== itemName && codeReferences(directiveCalls, rep.itemVar) ? rep.itemVar : undefined;
    if (copy) inRowCode([`let ${copy} = ${itemName}`]);
    lines.push(...rowScope.head);
    inRowCode([...signalNavStatements, ...eventNavStatements, ...mixedNavStatements]);
    if (guardVars.length > 0) inRowCode([`let ${guardVars.join(', ')}`]);
    const fillLine = lines.length;
    inRowCode([fillStatements.join('; ')]);
    onOneLine(commentFillStatements);
    onOneLine(signalFillStatements);
    onOneLine(mixedFillStatements);
    onOneLine(lateFillStatements);
    onOneLine(eventAddStatements);
    if (!batchRows) inRowCode([PLACE_ROW]);
    lines.push(...children.setup);
    if (needsCleanups) {
      inRowCode([
        `const _cleanups = []`,
        ...children.cleanups.map((cleanup) => `_cleanups.push(${cleanup})`),
        ...signalSubscriptions,
      ]);
    }
    lines.push(...directiveCalls);
    // The code the row keeps after it is created (its listeners, subscriptions and directives) reads the
    // row's item and index as they are now: the row's update assigns the new ones to the factory's
    // variables (and to the item's copy under the source's name), and the code reads those
    const kept = [...eventAddStatements, ...signalSubscriptions, ...children.cleanups, ...directiveCalls];
    const { update, keeps, follow } = rowUpdate(updateParts, usesIndex, kept, copy);
    if (follow) {
      lines.push(...follow.lines.map((line) => `        ${line}`), `        _cleanups.push(${follow.cleanup});`);
    }
    // Lean rows: no per-row update closure. Guard state and lazily resolved text nodes live
    // on the managed record, and one update function per list re-navigates from the row
    // element. Rows with a mixed signal+item binding that is not lifted keep their closure, and so
    // do rows whose listeners read the item or index.
    const leanRows = batchRows && mixedUpdateStatements.length === 0 && !keeps;
    const head = recordHead(key, usesIndex);
    if (leanRows) {
      lines[fillLine] = `        ${leanFillStatements.join('; ')};`;
      const leanParts = [...leanUpdateStatements, ...leanCommentUpdateStatements];
      const usedByUpdate = (v: string): boolean => leanParts.some((part) => part.includes(recordField(v)));
      const fields = [
        ...guardVars.filter(usedByUpdate).map((v) => `, ${v.slice(1)}: ${v}`),
        ...textVars.map((v) => `, ${v.slice(1)}: undefined`),
        ...commentVars.map((v) => `, ${v.slice(1)}: ${v}`),
      ].join('');
      const updateVar = `_update_${rep.id}`;
      lines.push(`        return { ${head}, update: ${updateVar}${fields} };`, `    };`);
      // Nothing to write again: every binding is the key's
      const body = leanParts.length > 0 ? ` const _el = _m.el; ${leanParts.join('; ')}; ` : '';
      lines.push(`    const ${updateVar} = (${body ? `${itemName}, ${indexVar}, _m` : ''}) => {${body}};`);
    } else {
      const elements = [...capturedEvents.values()].map((field) => `, ${field}: _d${field}`).join('');
      const owned = needsCleanups ? ', cleanups: _cleanups' : '';
      lines.push(`        return { ${head}, update: ${update}${owned}${elements} };`, `    };`);
    }
    let create = `${use(batchRows ? BIND_FN.BATCH_ROWS : BIND_FN.EACH_ROW)}(${batchRows ? `${rowVar}, ` : ''}${makeVar})`;
    if (hoistRows) {
      // The template root, the bind and update functions and what makes the rows move out of the outer row
      const bindLines = lines.splice(factoryStart);
      hoist.lines.push(...lines.splice(rowLine, 1), ...bindLines, `    const _br_${rep.id} = ${create};`);
      create = `_br_${rep.id}`;
    }
    lines.push(listCall(create, key, usesIndex));
    lines.splice(factoryStart, 0, ...hoisted);
    lines.push(...selectionSubscriptions.map((subscription) => `    ${subscription}`));
    emitListSource(rep, lines, cleanups, needsCleanups);
    // The container's listeners, once the rows are there
    lines.push(...delegatedListenerStatements.map((statement) => `    ${statement}`));
  };

  /**
   * The code that binds one template's own bindings, branches, lists, events and child components, for the
   * component and for every branch: each bound node reached through `scope` before any code changes the
   * DOM, then the writes, subscriptions and directives in one order. It goes into `lines`, and what
   * ends with the template into the array that the function around the code is given (CLEANUPS).
   */
  const emitBindings = (parts: TemplatePart, scope: NavScope, lines: string[]): void => {
    const statement = (line: string): void => void lines.push(`    ${line}`);
    const cleanup = (expr: string): void => statement(`${CLEANUPS}.push(${expr});`);
    const ids = [...new Set(parts.bindings.map((b) => b.id))];
    const isText = (id: string) => parts.bindings.some((b) => b.id === id && b.type === 'text');
    // Elements first: a text node's path can then start from one of them. An element the scope reaches
    // directly (the component's `_ns[i]`) is named by a statement.
    for (const id of ids.filter((id) => !isText(id))) {
      const expr = scope.at(id, nodeVar(id));
      if (expr !== nodeVar(id)) statement(`const ${nodeVar(id)} = ${expr};`);
    }
    for (const evt of parts.events) scope.at(evt.elementId, nodeVar(evt.elementId));
    for (const id of ids.filter(isText)) scope.text(id, nodeVar(id));

    // Simple bindings: the initial value, and one subscription per signal. In the component's own template,
    // a value the template holds, of a signal that still holds it, is there already: a branch is made later,
    // and a row for each item, so theirs are written.
    // The `value` of an element whose limits are expressions is written after those (see isLimited).
    const late = parts.bindings.filter((b) => isSimpleBinding(b) && isLimited(b, parts.bindings));
    const writeSimple = (bindings: SimpleBinding[]): void => {
      for (const binding of bindings) {
        if (scope === top && held.has(binding.signalName) && isInTemplate(binding)) continue;
        statement(`${simpleWrite(binding, `${binding.signalName}()`)};`);
      }
      for (const [signalName, signalBindings] of groupBindingsBySignal(bindings)) {
        cleanup(generateConsolidatedSubscription(signalName, signalBindings));
      }
    };
    writeSimple(parts.bindings.filter((b): b is SimpleBinding => isSimpleBinding(b) && !late.includes(b)));
    // Expression bindings re-run whenever any of their signals change; the guard skips the DOM write when
    // the result is unchanged. They run once first: subscribe(…, true) skips the initial notification.
    let nth = 0;
    for (const together of groupNeighbours(parts.bindings.filter(isExpressionBinding))) {
      const { id, signalNames } = together[0]!;
      const updFn = `_upd_${id}_${nth}`;
      const guards: string[] = [];
      const writes = together.map((binding) => {
        const guard = `_pv_${binding.id}_${nth++}`;
        // An attribute that can be left out is in the template as the empty text, which its guard starts as: a
        // first value of undefined is then a change, and takes the attribute out
        guards.push(canLeaveOut(binding) ? `${guard} = ''` : guard);
        return guardedWrite(guard, expressionWrite(binding), binding.expression).update;
      });
      const update = `() => { ${writes.join('; ')}; }`;
      // Followed as it runs (TRACKED): the function is an effect's, whose first run is the first write
      if (signalNames.includes(TRACKED)) {
        statement(`let ${guards.join(', ')};`);
        cleanup(`${use(BIND_FN.TRACK)}(${update})`);
        continue;
      }
      statement(`let ${guards.join(', ')}; const ${updFn} = ${update};`);
      statement(`${updFn}();`);
      for (const sig of signalNames) cleanup(`${sig}.subscribe(${updFn}, true)`);
    }
    writeSimple(late.filter(isSimpleBinding));

    // A when() without an else-branch: its template is a full sub-template, with the initializer a branch has
    for (const block of [...parts.conditionals, ...parts.whenElse]) whenCalls(block, scope).forEach(cleanup);
    for (const rep of parts.repeats) emitRepeat(rep, lines, scope);
    for (const line of buildEventListenerStatements(parts.events, scope)) statement(line);
    // A ref in a branch is cleared when the branch hides
    if (scope !== top)
      for (const evt of parts.events) if (evt.ref) cleanup(`() => { ${evt.handlerExpression}.el = null; }`);
    // Child components: mounted once, destroyed with the template around them
    for (const child of mounts.get(parts.id) ?? []) {
      const { setup, cleanups } = mountChild(child, '', scope);
      setup.forEach(statement);
      cleanups.forEach(cleanup);
    }
  };

  /** The function that binds a branch once it is in the page */
  const generateNestedInitializer = (part: TemplatePart, foreign: ForeignRoot | undefined): string => {
    const initializer = (code: string): string =>
      foreign && hasElement(part.template) ? `${use(BIND_FN.FOREIGN_BRANCH)}(${code})` : code;
    const { bindings, conditionals, whenElse, repeats, events } = part;
    if ([bindings, conditionals, whenElse, repeats, events, mounts.get(part.id) ?? []].every((of) => of.length === 0)) {
      return initializer('() => {}');
    }

    // Every node the branch binds is reached from the branch's first node, before any of the branch's
    // code changes the DOM
    const scope = branchScope(modelOf(part.template, foreign), '      ');
    const code: string[] = [];
    emitBindings(part, scope, code);
    return initializer([`(_c, ${CLEANUPS}) => {`, ...scope.head, ...code, '    }'].join('\n'));
  };

  // The component's own bindings, branches, lists, events and children
  emitBindings(part, top, lines);
  // The component's anchors are reached before any of its code changes the DOM
  if (fragment) lines.unshift('    _ctx.place();');
  lines.unshift(...top.head);
  if (top.usesRoot()) lines.unshift(`    const _r = _ctx.root;`);

  const code = lines.join('\n');
  // attributeWrite's calls of the attribute helper
  for (const helper of [BIND_FN.ATTRIBUTE, BIND_FN.SELECT_VALUE]) if (code.includes(`${helper}(`)) helpers.add(helper);
  return { code, staticTemplates, helpers };
};

/** Generate the static template declaration `name` for pre-compiled HTML; `helpers` gets the runtime helper it calls */
export const generateStaticTemplate = (
  content: string,
  name = '__tpl',
  foreign?: ForeignRoot,
  helpers?: Set<string>,
): string => `
  const ${name} = ${templateCall(content, foreign, (helper) => (helpers?.add(helper), helper))};`;

/**
 * Generate updated import statements — splits user-facing imports (from 'thane')
 * and compiler-internal imports (from 'thane/runtime') into two separate lines.
 *
 * This keeps the public API surface clean: `import { signal } from 'thane'`
 * never shows __registerComponent or __bindIf in IDE autocomplete.
 */
export const generateUpdatedImport = (
  importInfo: ImportInfo,
  requiredBindFunctions: string[],
  hotSignals = false,
): string => {
  const q = importInfo.quoteChar;
  const userImports = importInfo.namedImports;
  const internalImports = requiredBindFunctions;

  // Resolve the internal specifier from the user's module specifier.
  // 'thane' or 'thane/…' → 'thane/runtime', relative paths stay unchanged (dev/test).
  const spec = importInfo.moduleSpecifier;
  const internalSpec =
    spec === PUBLIC_RUNTIME_SPECIFIER || spec.startsWith(`${PUBLIC_RUNTIME_SPECIFIER}/`)
      ? INTERNAL_RUNTIME_SPECIFIER
      : spec;

  const lines: string[] = [];
  if (userImports.length > 0) {
    lines.push(`import { ${userImports.join(', ')} } from ${q}${spec}${q};`);
  }
  if (internalImports.length > 0) {
    lines.push(`import { ${internalImports.join(', ')} } from ${q}${internalSpec}${q};`);
  }
  // `thane dev`: the file's signals are kept through hot updates by a helper no built app imports
  if (hotSignals) lines.push(`import { ${HOT_RUNTIME_HELPER.SIGNAL} } from ${q}${HOT_RUNTIME_SPECIFIER}${q};`);
  return lines.join('\n');
};
