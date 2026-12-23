/**
 * Code generation for reactive binding compiler
 *
 * Generates JavaScript code for bindings, subscriptions, static templates,
 * imports, and the body of the component's binding function.
 */

import { KEY_MODIFIERS, keyModifiers, listenerOptions, needsOwnListener } from '../../utils/event-modifiers.js';
import type {
  ConditionalBlock,
  WhenElseBlock,
  RepeatBlock,
  BindingInfo,
  SimpleBinding,
  EventBinding,
  ItemEventBinding,
  EmitOptions,
  StaticTemplateInfo,
} from './types.js';
import { isExpressionBinding, isSimpleBinding } from './types.js';
import { generateStaticRepeatTemplate } from './repeat-analysis.js';
import { walkDirectives } from './directive-tree.js';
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
import type { ChildMountInfo, LiveProp } from './types.js';
import type { GeneratedInitBindingsArtifact, RuntimeHelperName } from '../../../contracts/index.js';
import {
  DOM_RUNTIME_SPECIFIER,
  HOT_RUNTIME_HELPER,
  HOT_RUNTIME_SPECIFIER,
  INTERNAL_RUNTIME_SPECIFIER,
  PUBLIC_RUNTIME_SPECIFIER,
} from '../../../contracts/index.js';

/**
 * Rows per batch clone for repeat() rows without cleanups: the reconciler clones a fragment of
 * this many rows at once and binds each, instead of one cloneNode and insertBefore per row.
 */
const ROW_BATCH_SIZE = 16;

// ============================================================================
// The Reconciler's Arguments
// ============================================================================

/**
 * The reconciler's arguments after its row factory: the key (a property's name as a string, when the key only
 * reads one, see keyProperty; otherwise the key function, or the index), the batch helper, and `true` for a list
 * whose bindings read the row's index. A production build leaves the reconciler's code for key functions, or for
 * the index, out of the runtime when its read of the app's lists found none (list-features.ts): a list that needs
 * what was left out, or that the read did not find, stops the build.
 */
const reconcilerArgs = (rep: RepeatBlock, usesIndex: boolean, emit: EmitOptions, batch?: string): string => {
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
  const key = keyProp ? `'${keyProp}'` : rep.trackByFn || '(_, i) => i';
  return `${key}${batch ? `, ${batch}` : usesIndex ? ', undefined' : ''}${usesIndex ? ', true' : ''}`;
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
const componentScope = (model: DomModel): NavScope & { used: () => boolean; usesRoot: () => boolean } => {
  let used = false;
  const scope = createScope(
    model,
    '    ',
    [
      ...model.elements.map((el) => ({ node: el, expr: `_ns[${el.order}]`, cost: 5 + String(el.order).length })),
      { node: null, expr: '_r', cost: 2 },
    ],
    (node) => {
      if (node.kind !== 'element') return undefined;
      used = true;
      return `_ns[${node.order}]`;
    },
  );
  return {
    ...scope,
    used: () => used || scope.head.some((line) => line.includes('_ns[')),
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

/** Allocates guard variable names for one row factory. */
const createGuardAllocator = (prefix: string) => {
  const vars: string[] = [];
  return {
    vars,
    next: (): string => {
      const name = `${prefix}${vars.length}`;
      vars.push(name);
      return name;
    },
    /** `let` declaration for every guard allocated so far, or '' when none. */
    declaration: (): string => (vars.length > 0 ? `let ${vars.join(', ')};` : ''),
  };
};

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
 * found through the reconciler's key map. Anything else keeps the general per-row path.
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

/**
 * Emit the list-level subscription for a selection binding. It remembers the previously
 * selected key, and on change clears the old row and marks the new one; rows that no longer
 * exist (or keys with no row) are skipped. Rows still compute the value on creation, so a row
 * created while selected starts in the right state. The unsubscribe goes into the list's `cleanups`.
 */
const buildSelectionSubscription = (
  repId: string,
  index: number,
  sel: SelectionBinding,
  path: number[],
  write: (target: string, value: string) => string,
  cleanups: string,
): string => {
  const nav = (managed: string) => (path.length === 0 ? `${managed}.el` : pathToSiblingNav(`${managed}.el`, path));
  const prev = `_sel_${repId}_${index}`;
  const rc = `_rc_${repId}`;
  return (
    `let ${prev} = ${sel.signalName}(); ` +
    `${cleanups}.push(${sel.signalName}.subscribe((_v) => { ` +
    `const _o = ${rc}.get(${prev}); if (_o) ${write(nav('_o'), sel.offValue)}; ` +
    `const _n = ${rc}.get(_v); if (_n) ${write(nav('_n'), sel.onValue)}; ` +
    `${prev} = _v; }, true));`
  );
};

// ============================================================================
// Row item names
// ============================================================================

/**
 * The name a row factory gives the row's item: the source's own, so that an inner list's item shadows
 * an outer one exactly as the source's scoping does. Names that start with `_` are the compiler's own
 * in row code (the event parameter `_e`, `_el`, `_ref`, guards), so such an item is called `_item` there.
 */
const rowItemName = (rep: RepeatBlock): string => (rep.itemVar && !rep.itemVar.startsWith('_') ? rep.itemVar : '_item');

/** A child a directive's code mounts: its index in the file names its variables (see OwnMount in index.ts) */
interface RowChildMount {
  cm: ChildMountInfo;
  globalIndex: number;
  follows?: string[] | undefined;
}

/** Whether an expression of a row reads the row's item or its index; undefined when it reads neither */
const rowReads = (rep: RepeatBlock, expr: string): { index: boolean } | undefined => {
  const index = !!rep.indexVar && expressionReferencesIdentifier(expr, rep.indexVar);
  return index || (!!rep.itemVar && expressionReferencesIdentifier(expr, rep.itemVar)) ? { index } : undefined;
};

/** A row expression as the row factory reads it: the item under the factory's name for it */
const inRow = (rep: RepeatBlock, expr: string): string =>
  rep.itemVar && rep.itemVar !== rowItemName(rep) ? replaceReferences(expr, rep.itemVar, rowItemName(rep)) : expr;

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

/** Result of partitioning item events into delegatable vs non-delegatable */
interface PartitionedEvents {
  delegatedByType: Map<string, DelegatedEvent[]>;
  nonDelegatable: ItemEventBinding[];
}

/**
 * Turn a row event attribute's expression into statements for the row listener body, where
 * the event is `_e`. An arrow function is inlined (its parameter declared as `_e`); a function
 * expression or a plain reference is called with the event; any other expression, such as the call
 * `select(item.id)`, runs as written.
 */
const inlineRowHandler = (handlerExpr: string): string => {
  const arrow = parseArrowFunction(handlerExpr);
  if (arrow) {
    const body = arrow.isBlockBody ? arrow.body.slice(1, -1).trim() : arrow.body;
    const param = arrow.params.replace(/^\(|\)$/g, '').trim();
    if (param === '') return body;
    // A parameter that has the listener's own name is the event already: `const _e = _e` reads itself before it
    // is set. The listener of a `bind:value` is written with that name.
    if (param === '_e') return `{ ${body}; }`;
    if (/^[A-Za-z_$][\w$]*$/.test(param)) return `{ const ${param} = _e; ${body}; }`;
    return `(${handlerExpr})(_e)`;
  }
  if (isFunctionExpressionText(handlerExpr)) return `(${handlerExpr})(_e)`;
  const trimmed = handlerExpr.trim();
  if (/^[A-Za-z_$][\w$.]*$/.test(trimmed)) return `${trimmed}(_e)`;
  return handlerExpr;
};

/**
 * Partition item events into delegatable (container-level listener) and
 * non-delegatable (a modifier that needs the element's own listener, or a missing path) groups.
 */
const partitionItemEvents = (
  itemEvents: ItemEventBinding[],
  eventElementPaths: Map<string, number[]> | undefined,
  rep: RepeatBlock,
  indexVar: string,
): PartitionedEvents => {
  const delegatedByType = new Map<string, DelegatedEvent[]>();
  const nonDelegatable: ItemEventBinding[] = [];

  if (!eventElementPaths) return { delegatedByType, nonDelegatable };

  // The elements that have a listener of their own, per event: an event the list does not delegate, .self and
  // .stop, and once, passive and capture, which are options of an element's own listener
  const ownListenerPaths = new Map<string, number[][]>();
  for (const evt of itemEvents) {
    const evtPath = eventElementPaths.get(evt.elementId);
    if (!evtPath || !needsOwnListener(evt.eventName, evt.modifiers)) continue;
    if (!ownListenerPaths.has(evt.eventName)) ownListenerPaths.set(evt.eventName, []);
    ownListenerPaths.get(evt.eventName)!.push(evtPath);
  }

  for (const evt of itemEvents) {
    const evtPath = eventElementPaths.get(evt.elementId);
    if (!evtPath) {
      nonDelegatable.push(evt);
      continue;
    }

    // A handler on or inside an element that has a listener of its own for the event is a listener too: the
    // element's listener runs as the event passes it, which is before the event reaches the list's listener,
    // and with .stop the event never gets there
    if (
      needsOwnListener(evt.eventName, evt.modifiers) ||
      (ownListenerPaths.get(evt.eventName) ?? []).some((own) => isWithin(own, evtPath))
    ) {
      nonDelegatable.push(evt);
      continue;
    }

    let handlerExpr = evt.handlerExpression;
    handlerExpr = inRow(rep, handlerExpr);
    if (rep.indexVar) {
      handlerExpr = replaceReferences(handlerExpr, rep.indexVar, indexVar);
    }
    // An arrow function with a block body may return, which would leave the listener: where other handlers
    // follow it, it is called
    const blockBody = parseArrowFunction(handlerExpr)?.isBlockBody === true;

    if (!delegatedByType.has(evt.eventName)) {
      delegatedByType.set(evt.eventName, []);
    }
    delegatedByType.get(evt.eventName)!.push({
      path: evtPath,
      handlerExpr: inlineRowHandler(handlerExpr),
      handlerCall: blockBody ? `(${handlerExpr})(_e)` : inlineRowHandler(handlerExpr),
      modifiers: evt.modifiers,
    });
  }

  return { delegatedByType, nonDelegatable };
};

/**
 * Build delegated listener statements — one addEventListener per event type on the container.
 * Each listener walks from _e.target up to the item root, reads __d, and dispatches. `captured`
 * names, per event, the row property that holds its element (see emitRepeat): in a row whose
 * when() content comes and goes, an element's position is only known at creation.
 *
 * The handlers of one event run as listeners on their elements would while the event bubbles: every handler
 * whose element the target is in, the innermost first and the row's own last. A key modifier skips its own
 * handler only, and `.prevent` runs once the key has passed. (`.stop` is never here: see needsOwnListener.)
 * A handler that no other can follow, because no later one is on its element or around it, ends the listener.
 */
const buildDelegatedListenerStatements = (
  delegatedByType: Map<string, DelegatedEvent[]>,
  containerVar: string,
  itemName: string,
  indexVar: string,
  captured?: Map<DelegatedEvent, string>,
): string[] => {
  const statements: string[] = [];

  for (const [eventName, events] of delegatedByType) {
    // Walk up to the row once, remembering the row child the target came through (`_cell`).
    // Each handler first compares that child with its own compiled position, so only the
    // one handler whose subtree the target is in runs a containment check, and only for
    // the part of its path below the cell.
    const finalBody = [
      `let _row = _e.target, _cell = null;`,
      `while (_row && _row.parentNode !== ${containerVar}) { _cell = _row; _row = _row.parentNode; }`,
      `if (!_row || !_row.__d) return;`,
      `const ${itemName} = _row.__d;`,
    ];
    // A handler that reads the index reads the row's (`__i`, kept by the row's update)
    if (events.some((evt) => expressionReferencesIdentifier(evt.handlerExpr, indexVar))) {
      finalBody.push(`const ${indexVar} = _row.__i;`);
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

      let inElement: string | undefined;
      const capturedAs = captured?.get(evt);
      if (capturedAs) {
        inElement = `_row.${capturedAs}.contains(_e.target)`;
      } else if (evt.path.length > 0) {
        const [cellIndex, ...rest] = evt.path;
        const cellExpr = pathToSiblingNav('_row', [cellIndex!]);
        inElement =
          rest.length === 0
            ? `_cell !== null && _cell === ${cellExpr}`
            : `_cell !== null && _cell === ${cellExpr} && ${pathToSiblingNav('_cell', rest)}?.contains(_e.target)`;
      }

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

/**
 * Build per-item addEventListener statements for non-delegatable events.
 * Returns { navStatements, addStatements } for insertion into createItem.
 */
const buildNonDelegatableEventStatements = (
  nonDelegatableEvents: ItemEventBinding[],
  eventElementPaths: Map<string, number[]> | undefined,
  elementBindings: { path: number[] }[],
  navVarNames: string[],
  rep: RepeatBlock,
  indexVar: string,
): { navStatements: string[]; addStatements: string[] } => {
  const navStatements: string[] = [];
  const addStatements: string[] = [];

  if (nonDelegatableEvents.length === 0 || !eventElementPaths) {
    return { navStatements, addStatements };
  }

  const pathToBindingVar = new Map<string, string>();
  for (let i = 0; i < elementBindings.length; i++) {
    const eb = elementBindings[i]!;
    pathToBindingVar.set(JSON.stringify(eb.path), navVarNames[i]!);
  }

  const eventElVarMap = new Map<string, string>();
  let eventElIdx = 0;

  for (const evt of nonDelegatableEvents) {
    if (!eventElVarMap.has(evt.elementId)) {
      const evtPath = eventElementPaths.get(evt.elementId);
      if (evtPath) {
        const existingVar = pathToBindingVar.get(JSON.stringify(evtPath));
        if (existingVar) {
          eventElVarMap.set(evt.elementId, existingVar);
        } else {
          const varName = `_ev${eventElIdx++}`;
          eventElVarMap.set(evt.elementId, varName);
          if (evtPath.length === 0) {
            navStatements.push(`const ${varName} = _el`);
          } else {
            navStatements.push(`const ${varName} = ${pathToSiblingNav('_el', evtPath)}`);
          }
        }
      }
    }
  }

  for (const evt of nonDelegatableEvents) {
    const elVar = eventElVarMap.get(evt.elementId);
    if (!elVar) continue;
    let handlerExpr = evt.handlerExpression;
    handlerExpr = inRow(rep, handlerExpr);
    if (rep.indexVar) {
      handlerExpr = replaceReferences(handlerExpr, rep.indexVar, indexVar);
    }
    handlerExpr = inlineRowHandler(handlerExpr);
    addStatements.push(
      `${elVar}.addEventListener('${evt.eventName}', ${listenerWithModifiers(evt.eventName, evt.modifiers, handlerExpr)})`,
    );
  }

  return { navStatements, addStatements };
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

/** Generate binding update code for a single simple binding. */
const generateBindingUpdateCode = (binding: SimpleBinding): string => simpleWrite(binding, 'v');

/**
 * The DOM write for an expression binding, as a function of the value expression, keyed on
 * the binding's element/marker variable. Returns undefined for binding kinds with no write.
 */
const expressionWrite = (binding: {
  id: string;
  type: SimpleBinding['type'];
  property?: string | undefined;
  domProperty?: string | undefined;
  expression?: string | undefined;
}): ((value: string) => string) | undefined => {
  const node = nodeVar(binding.id);
  if (binding.type === 'text') return (v) => `${node}.data = (${v}) ?? ''`;
  if (binding.type === 'attr' && binding.property) return (v) => attributeWrite(node, binding, v);
  if (binding.type === 'style' && binding.property)
    return (v) => `${node}.style.setProperty('${binding.property}', ${v})`;
  return undefined;
};

/**
 * Generate initial value assignment code for a simple binding
 */
const generateInitialValueCode = (binding: SimpleBinding): string => simpleWrite(binding, `${binding.signalName}()`);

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
 * Generate a consolidated subscription for multiple bindings of the same signal
 */
const generateConsolidatedSubscription = (signalName: string, bindings: SimpleBinding[]): string => {
  if (bindings.length === 1) {
    const update = generateBindingUpdateCode(bindings[0]!);
    return `${signalName}.subscribe(v => { ${update}; }, true)`;
  }
  const updates = bindings.map((b) => `      ${generateBindingUpdateCode(b)};`).join('\n');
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

/** A when() condition that is a bare signal read (`show()`): bound by `__bindIf` on the signal itself. */
const isSimpleConditional = (cond: ConditionalBlock): boolean =>
  cond.signalNames.length === 1 && cond.jsExpression === `${cond.signalName}()`;

/**
 * Generate the body of the component's binding function (`__b`) and the static templates.
 * Child components are mounted where their anchor is: the top-level ones by the body itself,
 * the others by the directive that contains them. `helpers` holds every runtime helper the
 * generated code calls, so that the component imports exactly those. For an exported fragment
 * (`fragment`), the body binds a copy of the template that is not in the page yet: it reaches the
 * nodes it binds, then puts the copy in its place (`_ctx.place()`), then binds. `held` names the signals
 * whose first value the template holds and which still hold it when this code runs (see held-signals.ts).
 */
export const generateInitBindingsFunction = (
  bindings: BindingInfo[],
  conditionals: ConditionalBlock[],
  whenElseBlocks: WhenElseBlock[] = [],
  repeatBlocks: RepeatBlock[] = [],
  eventBindings: EventBinding[] = [],
  emit: EmitOptions,
  childMountsByDirective?: Map<string, RowChildMount[]>,
  topLevelChildMounts: RowChildMount[] = [],
  componentTemplate = '',
  childHosts: ReadonlySet<string> = new Set(),
  fragment = false,
  held: ReadonlySet<string> = new Set(),
  foreign?: ForeignRoot,
): GeneratedInitBindingsArtifact => {
  const lines: string[] = [];
  // The component template's elements, by position
  const top = componentScope(modelOf(componentTemplate, foreign));
  const staticTemplates: string[] = []; // Collect static templates for repeat optimizations
  const helpers = new Set<RuntimeHelperName>();
  /** A runtime helper's name, recorded as used where the call to it is emitted. */
  const use = (helper: RuntimeHelperName): RuntimeHelperName => {
    helpers.add(helper);
    return helper;
  };
  // A child's props, as written, in the row factory that mounts it: the factory's parameters have the
  // source's names (rowItemName), so the props read the row's item, and an outer row's, as written.
  const rowProps = (props: string, rep: RepeatBlock | undefined): string => (rep ? inRow(rep, props) : props);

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
  const mountChild = (
    { cm, globalIndex, follows = [] }: RowChildMount,
    indent: string,
    scope: NavScope,
    rep?: RepeatBlock,
  ): { setup: string[]; cleanups: string[]; update?: string; readsIndex?: boolean } => {
    const varName = `_cm${globalIndex}`;
    // An imported fragment: its nodes go before its placeholder
    if (cm.fragment) {
      const anchor = scope.at(`${cm.anchorId}.`, `_cma${globalIndex}`);
      return { setup: [], cleanups: [`${use(BIND_FN.MOUNT_FRAGMENT)}(${anchor}, ${cm.componentName})`] };
    }
    const props = rowProps(cm.propsExpression, rep);
    const live = liveProps(cm.live, indent);
    const setup: string[] = [...live.setup];
    let host: string;
    if (childHosts.has(cm.anchorId)) host = scope.at(cm.anchorId, varName);
    else {
      const anchor = scope.at(`${cm.anchorId}.`, `_cma${globalIndex}`);
      setup.push(
        `${indent}const ${varName} = document.createElement('${hostTag(emit.selector(cm.selector))}');`,
        `${indent}${anchor}.replaceWith(${varName});`,
      );
      host = varName;
    }
    const reads = rep && rowReads(rep, cm.propsExpression);
    if (!reads && follows.length === 0 && !cm.remounts) {
      return {
        setup,
        cleanups: [...live.cleanups, `${use(BIND_FN.DESTROY_CHILD)}(${cm.componentName}.__f(${host}, ${props}))`],
      };
    }
    const name = `_cd${globalIndex}`;
    const update = `${name}.u(${props})`;
    setup.push(`${indent}const ${name} = ${use(BIND_FN.ROW_CHILD)}(${cm.componentName}, ${host}, ${props});`);
    const spread = cm.remounts ? respread(name, `_cp${globalIndex}`, props, indent) : undefined;
    if (spread) setup.push(spread.setup);
    return {
      setup,
      cleanups: [
        ...live.cleanups,
        `${name}.d`,
        ...follows.map((signal) => `${signal}.subscribe(() => ${update}, true)`),
        ...(spread?.cleanups ?? []),
      ],
      ...(reads ? { update, readsIndex: reads.index } : {}),
    };
  };
  /**
   * The children inside one directive's template (a branch or a row), mounted by its code; in a row,
   * `updates` gives the children whose props read the row the props for its new item.
   */
  const generateMountInfo = (
    directiveId: string,
    indent: string,
    scope: NavScope,
    rep?: RepeatBlock,
  ): { setupLines: string[]; cleanupExprs: string[]; updates: string[]; readsIndex: boolean } => {
    const setupLines: string[] = [];
    const cleanupExprs: string[] = [];
    const updates: string[] = [];
    let readsIndex = false;
    for (const mount of childMountsByDirective?.get(directiveId) ?? []) {
      const child = mountChild(mount, indent, scope, rep);
      setupLines.push(...child.setup);
      cleanupExprs.push(...child.cleanups);
      if (child.update) updates.push(child.update);
      readsIndex ||= !!child.readsIndex;
    }
    return { setupLines, cleanupExprs, updates, readsIndex };
  };

  const buildEventListenerStatements = (events: EventBinding[], scope: NavScope): string[] =>
    events.map((evt) => {
      const el = scope.at(evt.elementId, nodeVar(evt.elementId));
      return evt.ref
        ? `${evt.handlerExpression}.el = ${el};`
        : `${el}.addEventListener('${evt.eventName}', ${compileEventHandler(evt)});`;
    });
  // Events inside when() content (and whenElse branches nested in it) are bound by the branch
  // initializer, not at the top level. Row events belong to the row generator.
  const conditionalEventIds = new Set<string>();
  const addEventIds = (events: EventBinding[]) => events.forEach((evt) => conditionalEventIds.add(evt.id));
  walkDirectives(
    { conditionals },
    {
      cond: (cond) => addEventIds(cond.nestedEventBindings),
      whenElse: (we) => addEventIds([...we.thenEventBindings, ...we.elseEventBindings]),
      repeat: () => false,
    },
  );
  // Collect top-level subscription unsubscribe handles for cleanup on destroy
  lines.push(`    const _subs = [];`);

  // The call that binds a when() block between its two anchors (reached through `scope`):
  // `__bindIf` for a bare signal read, otherwise `__bindIfExpr` over every signal the condition
  // reads. The content's initializer is the branch initializer at every level, a row's too.
  // Callers add their wrapper.
  const whenCall = (cond: ConditionalBlock, scope: NavScope): string => {
    const initCode = generateNestedInitializer(
      cond.nestedBindings,
      cond.nestedConditionals,
      cond.nestedWhenElse,
      cond.nestedRepeats,
      cond.id,
      cond.nestedEventBindings,
      cond.templateContent,
      cond.foreign,
    );
    const template = markupIn(cond.templateContent, cond.foreign);
    const range = `${scope.at(`${cond.id}(`, `_ws_${cond.id}`)}, ${scope.at(`${cond.id})`, `_we_${cond.id}`)}`;
    if (cond.signalNames.includes(TRACKED)) {
      return trackedWhen(cond.jsExpression, [`${use(BIND_FN.IF)}(${range}, _tv, \`${template}\`, ${initCode})`]);
    }
    if (isSimpleConditional(cond)) {
      return `${use(BIND_FN.IF)}(${range}, ${cond.signalName}, \`${template}\`, ${initCode})`;
    }
    const signals = cond.signalNames.join(', ');
    return `${use(BIND_FN.IF_EXPR)}(${range}, [${signals}], () => ${cond.jsExpression}, \`${template}\`, ${initCode})`;
  };

  // A condition that is followed as it runs (TRACKED): a signal holds its value, written by a tracked
  // function, and `calls` bind their blocks on that signal, `_tv`. One cleanup ends them all.
  const trackedWhen = (condition: string, calls: string[]): string =>
    `((_tv) => { const _te = [${use(BIND_FN.TRACK)}(() => { _tv(!!(${condition})); }), ${calls.join(', ')}]; ` +
    `return () => { for (const _end of _te) _end(); }; })(${use(BIND_FN.SIGNAL)}())`;

  // The two `__bindIfExpr` calls that bind a whenElse() block over its three anchors: the then
  // branch between the first two on the condition, the else branch between the last two on its
  // negation. Callers add their wrapper.
  const whenElseCalls = (we: WhenElseBlock, scope: NavScope): string[] => {
    const thenInit = generateNestedInitializer(
      we.thenBindings,
      we.thenConditionals,
      we.thenWhenElse,
      we.thenRepeats,
      we.thenId,
      we.thenEventBindings ?? [],
      we.thenTemplate,
      we.foreign,
    );
    const elseInit = generateNestedInitializer(
      we.elseBindings,
      we.elseConditionals,
      we.elseWhenElse,
      we.elseRepeats,
      we.elseId,
      we.elseEventBindings ?? [],
      we.elseTemplate,
      we.foreign,
    );
    const signals = we.signalNames.join(', ');
    const [start, middle, end] = (['(', '|', ')'] as const).map((kind, i) =>
      scope.at(`${we.thenId}${kind}`, `_w${'sme'[i]}_${we.thenId}`),
    );
    const call = (range: string, condition: string, template: string, init: string, sources = signals) =>
      `${use(BIND_FN.IF_EXPR)}(${range}, [${sources}], () => ${condition}, \`${markupIn(template, we.foreign)}\`, ${init})`;
    if (we.signalNames.includes(TRACKED)) {
      return [
        trackedWhen(we.jsExpression, [
          call(`${start}, ${middle}`, '_tv()', we.thenTemplate, thenInit, '_tv'),
          call(`${middle}, ${end}`, '!_tv()', we.elseTemplate, elseInit, '_tv'),
        ]),
      ];
    }
    return [
      call(`${start}, ${middle}`, we.jsExpression, we.thenTemplate, thenInit),
      call(`${middle}, ${end}`, `!(${we.jsExpression})`, we.elseTemplate, elseInit),
    ];
  };

  // A list's source, after its reconciler: the `_items_` thunk, the optional empty-template
  // sync, the initial reconcile, one subscription per source signal into `cleanups`, and the
  // reconciler's clearAll.
  const emitListSource = (
    rep: RepeatBlock,
    reconcilerVar: string,
    containerVar: string,
    anchorVar: string,
    lines: string[],
    cleanups: string,
  ): void => {
    const itemsVar = `_items_${rep.id}`;
    const emptyVar = `_empty_${rep.id}`;
    const syncVar = `_syncEmpty_${rep.id}`;
    // A list whose source is followed as it runs (TRACKED): a signal holds it, written by a tracked function.
    // It starts empty, which is what the list shows when the function's first run throws.
    const tracked = rep.signalNames.includes(TRACKED);
    if (tracked) {
      lines.push(`    const ${itemsVar} = ${use(BIND_FN.SIGNAL)}([]);`);
      lines.push(`    ${cleanups}.push(${use(BIND_FN.TRACK)}(() => { ${itemsVar}(${rep.itemsExpression}); }));`);
    } else lines.push(`    const ${itemsVar} = () => ${rep.itemsExpression};`);
    if (rep.emptyTemplate) {
      lines.push(`    let ${emptyVar};`);
      lines.push(
        `    const ${syncVar} = (items) => { items.length ? ${emptyVar}?.remove() : ${containerVar}.insertBefore(${emptyVar} ??= ${templateCall(rep.emptyTemplate, rep.foreign, use)}.content.firstElementChild, ${anchorVar}); };`,
      );
    }
    lines.push(`    ${reconcilerVar}.reconcile(${itemsVar}());`);
    if (rep.emptyTemplate) lines.push(`    ${syncVar}(${itemsVar}());`);
    const onChange = rep.emptyTemplate
      ? `const items = ${itemsVar}(); ${reconcilerVar}.reconcile(items); ${syncVar}(items);`
      : `${reconcilerVar}.reconcile(${itemsVar}());`;
    if (tracked) lines.push(`    ${cleanups}.push(${itemsVar}.subscribe(() => { ${onChange} }, true));`);
    (tracked ? [] : buildRepeatSubscriptionSources(rep)).forEach((source, sourceIdx) => {
      const sourceVar = `_rsrc_${rep.id}_${sourceIdx}`;
      lines.push(`    const ${sourceVar} = ${source};`);
      lines.push(
        `    ${cleanups}.push(typeof ${sourceVar}?.subscribe === 'function' ? ${sourceVar}.subscribe(() => { ${onChange} }, true) : () => {});`,
      );
    });
    // When the scope ends (destroy, a branch hiding, a row going), the rows' own cleanups run too
    lines.push(`    ${cleanups}.push(() => ${reconcilerVar}.clearAll());`);
  };

  // A row's bindings to component signals: navigation to each bound element (`_sN`), the first
  // writes, and one subscription per signal into the row's `_cleanups`. Attribute and style bindings
  // are reached by element path from `_el`; a text binding's text node (`_stN`) through the row's
  // scope, which declares it in its head.
  const emitRowSignalBindings = (
    staticInfo: StaticTemplateInfo,
    nodes: NavScope,
  ): { nav: string[]; fill: string[]; subscriptions: string[] } => {
    const nav: string[] = [];
    const fill: string[] = [];
    const subscriptions: string[] = [];
    const bind = (write: string, signalNames: string[] | undefined, signalName: string) => {
      // Followed as it runs (TRACKED): the function is an effect's, whose first run is the first write
      if (signalNames?.includes(TRACKED)) {
        subscriptions.push(`_cleanups.push(${use(BIND_FN.TRACK)}(() => { ${write}; }))`);
        return;
      }
      fill.push(write);
      for (const s of signalNames ?? [signalName]) {
        subscriptions.push(`_cleanups.push(${s}.subscribe(() => { ${write}; }, true))`);
      }
    };
    (staticInfo.signalElementBindings ?? []).forEach((sb, i) => {
      const varName = `_s${i}`;
      nav.push(`const ${varName} = ${sb.path.length === 0 ? '_el' : pathToSiblingNav('_el', sb.path)}`);
      const signalCall = sb.expression ?? `${sb.signalName}()`;
      // Only attr/style — text bindings use signalCommentBindings
      if (sb.type === 'attr' && sb.property) {
        bind(attributeWrite(varName, sb, signalCall), sb.signalNames, sb.signalName);
      } else if (sb.type === 'style' && sb.property) {
        bind(`${varName}.style.setProperty('${sb.property}', ${signalCall})`, sb.signalNames, sb.signalName);
      }
    });
    (staticInfo.signalCommentBindings ?? []).forEach((scb, i) => {
      const text = nodes.text(scb.commentId, `_st${i}`);
      const signalCall = scb.expression ?? `${scb.signalName}()`;
      bind(`${text}.data = (${signalCall}) ?? ''`, scb.signalNames, scb.signalName);
    });
    return { nav, fill, subscriptions };
  };

  // One repeat() list: the anchor lookup, the row template, the row factory and the
  // subscriptions, written as statements into `lines`. `scope` reaches the list's anchor, and its
  // unsubscribes go into `cleanups`. Component-level lists write straight into the binding function
  // (`_subs`); a list inside a when()/whenElse() branch writes into that branch's initializer, where a
  // block-scoped `_subs` collects them; a list inside a row writes into the row factory, into the
  // row's `_cleanups`. A row factory is a function of its own, and its item has the source's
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
    cleanups = '_subs',
    hoist?: { lines: string[]; outerNames: string[] },
  ): void => {
    // The list's anchor comment, reached through the scope, which declares it in its head
    const anchorLine = (anchorVar: string): void => void scope.at(`${rep.id}.`, anchorVar);
    const indexVar = rep.indexVar || '_idx';
    const itemName = rowItemName(rep);
    const hasNestedRepeats = rep.nestedRepeats.length > 0;
    const hasNestedConditionals = rep.nestedConditionals.length > 0;
    const hasItemEvents = rep.itemEvents.length > 0;
    /** Whether a row's update (`parts`) calls the row's item: the row then follows the item (see rowUpdate). */
    const followsItem = (parts: string[]): boolean => codeCalls(parts, itemName);
    // What a signal of the row holds. `<item>$v` holds the value of an item that is a signal: writing it calls
    // the item, so the row follows the item (see rowUpdate)
    const rowSignalValue = (v: string): string =>
      v === `${rep.itemVar}$` ? itemName : v === `${rep.itemVar}$v` ? `${itemName}()` : indexVar;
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

    // A row that is a child component call (`(item) => Card({ item })`) has no markup of its
    // own: each row mounts the component into a host element.
    const directRepeatComponent = childMountsByDirective?.get(rep.id) ? null : rep.componentRow;
    if (directRepeatComponent) {
      const anchorVar = `_a_${rep.id}`;
      const containerVar = `_ct_${rep.id}`;
      const reconcilerVar = `_rc_${rep.id}`;
      const propsExpr = rowProps(directRepeatComponent.propsExpression, rep);
      // One whose props read the row's item or index gets the props for the row's new item (see __rc)
      const reads = rowReads(rep, directRepeatComponent.propsExpression);
      const follows = directRepeatComponent.follows ?? [];
      // The row's signals: its props that are followed as they run read its item and index through them
      const rowSignals = rep.rowSignalVars ?? [];
      const usesIndex = !!reads?.index || rowSignals.includes(`${indexVar}$`);

      anchorLine(anchorVar);
      lines.push(`    const ${containerVar} = ${anchorVar}.parentNode;`);
      lines.push(`    const ${reconcilerVar} = ${use(BIND_FN.KEYED_RECONCILER)}(${containerVar}, ${anchorVar},`);
      lines.push(`      (${itemName}, ${indexVar}, _ref) => {`);
      lines.push(`        const _el = document.createElement('div');`);
      lines.push(`        _insertBefore.call(${containerVar}, _el, _ref);`);
      for (const v of rowSignals) {
        lines.push(`        const ${v} = ${use(BIND_FN.SIGNAL)}(${rowSignalValue(v)});`);
      }
      const live = liveProps(directRepeatComponent.live, '        ');
      lines.push(...live.setup);
      // What the row keeps after it is created that reads its item or index (see rowUpdate)
      const kept: string[] = [];
      const rowCleanups = [...live.cleanups];
      if (reads || follows.length > 0 || directRepeatComponent.remounts) {
        lines.push(
          `        const _cd = ${use(BIND_FN.ROW_CHILD)}(${directRepeatComponent.componentName}, _el, ${propsExpr});`,
        );
        const spread = directRepeatComponent.remounts ? respread('_cd', '_cp', propsExpr, '        ') : undefined;
        if (spread) lines.push(spread.setup);
        kept.push(
          ...follows.map((signal) => `${signal}.subscribe(() => _cd.u(${propsExpr}), true)`),
          ...(spread?.cleanups ?? []),
        );
        rowCleanups.push('_cd.d', ...kept);
      } else {
        rowCleanups.push(
          `${use(BIND_FN.DESTROY_CHILD)}(${directRepeatComponent.componentName}.__f(_el, ${propsExpr}))`,
        );
      }
      const { update, follow } = rowUpdate(
        [...(reads ? [`_cd.u(${propsExpr})`] : []), ...rowSignals.map((v) => `${v}(${rowSignalValue(v)})`)],
        usesIndex,
        kept,
      );
      for (const line of follow?.lines ?? []) lines.push(`        ${line}`);
      if (follow) rowCleanups.push(follow.cleanup);
      lines.push(
        `        return { el: _el, cleanups: [${rowCleanups.join(', ')}], value: ${itemName}, update: ${update} };`,
      );
      lines.push(`      },`);
      lines.push(`    ${reconcilerArgs(rep, usesIndex, emit)});`);
      emitListSource(rep, reconcilerVar, containerVar, anchorVar, lines, cleanups);
      return;
    }

    {
      // Use optimized template-based approach
      const staticInfo = generateStaticRepeatTemplate(
        rep.itemTemplate,
        rep.itemBindings,
        rep.itemEvents,
        rep.signalBindings,
        rep.foreign,
      );
      // The row's text nodes, directive and list anchors and child hosts, reached from `_el` by
      // path in the row template as emitted. Every one is declared (the scope's head)
      // before the row's first write.
      const rowModel = modelOf(staticInfo.staticHtml, rep.foreign);
      const rowScope = createScope(rowModel, '        ', [{ node: rowModel.roots[0]!, expr: '_el', cost: 2 }]);

      const hasCommentBindings = rep.itemBindings.some(
        (b) => b.type === 'text' && b.textBindingMode === 'commentMarker',
      );
      const hasSignalCommentBindings = (staticInfo.signalCommentBindings?.length ?? 0) > 0;
      const hasAnyBindings =
        staticInfo.elementBindings.length > 0 ||
        hasCommentBindings ||
        hasSignalCommentBindings ||
        (staticInfo.signalElementBindings?.length ?? 0) > 0 ||
        (staticInfo.mixedSignalItemBindings?.length ?? 0) > 0 ||
        hasItemEvents ||
        hasNestedConditionals ||
        hasNestedRepeats ||
        rep.nestedWhenElse.length > 0;

      if (hasAnyBindings) {
        // Generate static template identifier
        const templateId = `__tpl_${rep.id}`;

        // Generate static template IIFE
        staticTemplates.push(`  const ${templateId} = ${templateCall(staticInfo.staticHtml, rep.foreign, use)};`);

        // Fully inlined repeat — inline navigation code, no runtime navigatePath
        // Generate inlined navigation code for each bound element
        const navVarNames: string[] = [];
        const navStatements: string[] = [];
        const navExprs: string[] = [];
        for (let i = 0; i < staticInfo.elementBindings.length; i++) {
          const eb = staticInfo.elementBindings[i]!;
          const varName = `_e${i}`;
          navVarNames.push(varName);
          const expr = eb.path.length === 0 ? '_el' : pathToSiblingNav('_el', eb.path);
          navExprs.push(expr);
          navStatements.push(`const ${varName} = ${expr}`);
        }
        // Optimize: reuse earlier navigation variables for shared path prefixes
        // e.g., _e0 = _el.firstElementChild, _e1 = _el.firstElementChild.nextElementSibling.firstElementChild
        // becomes _e1 = _e0.nextElementSibling.firstElementChild (saves one DOM property access per row)
        for (let j = 1; j < navExprs.length; j++) {
          for (let i = j - 1; i >= 0; i--) {
            const prefix = navExprs[i]!;
            if (navExprs[j]!.startsWith(prefix + '.')) {
              const suffix = navExprs[j]!.substring(prefix.length);
              navStatements[j] = `const ${navVarNames[j]} = ${navVarNames[i]}${suffix}`;
              break;
            }
          }
        }

        // Generate fill statements using inlined var names. Every write is redundancy-guarded:
        // the row keeps the last value written per binding and skips writes that would not
        // change the DOM (see guardedWrite).
        const guards = createGuardAllocator('_p');
        const fillStatements: string[] = [];
        // The same writes for lean rows, which declare no text node variable: theirs is a field of the record
        const leanFillStatements: string[] = [];
        // The writes of a `value` whose limits read signals: they come after those (see isLimit)
        const lateFillStatements: string[] = [];
        const lateUpdateStatements: string[] = [];
        const limitedPaths = new Set(
          [...(staticInfo.signalElementBindings ?? []), ...(staticInfo.mixedSignalItemBindings ?? [])]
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
        let textNodeCount = 0;
        for (let i = 0; i < staticInfo.elementBindings.length; i++) {
          const eb = staticInfo.elementBindings[i]!;
          const varName = navVarNames[i]!;
          for (const binding of eb.bindings) {
            const expr = inRow(rep, binding.expression);
            let gw: GuardedWrite | undefined;
            let leanFill: string | undefined;
            if (binding.type === 'text') {
              // Sole-content text bindings: the element is empty in the static template and the
              // fill writes textContent, the cheapest way to create the Text node. The first
              // guarded update resolves that node lazily (`??=`) and every update writes its
              // nodeValue: a string store on an existing node instead of textContent discarding
              // the child and allocating a new one per write. Rows that never update never pay
              // the read; an empty value leaves no node, so the update falls back to textContent
              // and resolves again next time.
              const textVar = `_t${textNodeCount++}`;
              textVars.push(textVar);
              const guard = guards.next();
              const textUpdate = (g: string, t: string, target: string): string =>
                `if (${g} !== (${g} = ${expr})) (${t} ??= ${target}.firstChild) ? (${t}.nodeValue = ${g} ?? '') : (${target}.textContent = ${g} ?? '')`;
              leanFill = `${varName}.textContent = (${guard} = ${expr}) ?? ''`;
              gw = { fill: `${leanFill}; let ${textVar}`, update: textUpdate(guard, textVar, varName) };
              // The shared update navigates only when a binding actually changes, and the text
              // node cache on the record makes that a one-time cost per row
              leanUpdateStatements.push(textUpdate(recordField(guard), recordField(textVar), navExprs[i]!));
            } else if (binding.type === 'attr' && binding.property) {
              const guard = guards.next();
              const write = (v: string) => attributeWrite(varName, binding, v);
              gw = guardedWrite(guard, write, expr, binding.staticValue);
              const leanWrite = (v: string) => attributeWrite(navExprs[i]!, binding, v);
              leanUpdateStatements.push(
                guardedWrite(guard, leanWrite, expr, binding.staticValue, recordField(guard)).update,
              );
            }
            if (gw) {
              const late = binding.type === 'attr' && binding.property === 'value' && limitedPaths.has(eb.path.join());
              (late ? lateFillStatements : fillStatements).push(gw.fill);
              leanFillStatements.push(leanFill ?? gw.fill);
              (late ? lateUpdateStatements : updateStatements).push(gw.update);
            }
          }
        }

        // Comment-marker item bindings (mixed-content text bindings)
        const commentBindings = rep.itemBindings.filter(
          (b) => b.type === 'text' && b.textBindingMode === 'commentMarker',
        );
        const commentFillStatements: string[] = [];
        const commentUpdateStatements: string[] = [];
        // A text that reads a signal of the component beside the item follows that signal too
        const commentSubscriptions: string[] = [];
        commentBindings.forEach((cb, i) => {
          const expr = inRow(rep, cb.expression);
          // The text node after the marker, reached by path once per row; fill and update write to it
          const textVar = rowScope.text(cb.elementId, `_c${i}`);
          commentVars.push(textVar);
          const guard = guards.next();
          const gw = guardedWrite(guard, (v) => `${textVar}.data = (${v}) ?? ''`, expr);
          commentFillStatements.push(gw.fill);
          commentUpdateStatements.push(gw.update);
          for (const sigName of cb.outerSignalNames ?? []) {
            commentSubscriptions.push(`_cleanups.push(${sigName}.subscribe(() => { ${gw.update}; }, true))`);
          }
          const rec = recordField(textVar);
          leanCommentUpdateStatements.push(
            guardedWrite(guard, (v) => `${rec}.data = (${v}) ?? ''`, expr, undefined, recordField(guard)).update,
          );
        });

        // Signal binding navigation and fill (Step 13), and signal text bindings (Step 13b)
        const {
          nav: signalNavStatements,
          fill: signalFillStatements,
          subscriptions: signalSubscriptions,
        } = emitRowSignalBindings(staticInfo, rowScope);
        signalSubscriptions.push(...commentSubscriptions);

        // Mixed signal+item binding navigation, fill, subscription & update (Step 13c)
        const mixedNavStatements: string[] = [];
        const mixedFillStatements: string[] = [];
        const mixedUpdateStatements: string[] = [];
        // Selection bindings are lifted out of the row: one subscription per list (emitted after
        // the reconciler exists) instead of one per row
        const selectionSubscriptions: string[] = [];
        // In a row whose when()/whenElse() content or inner list rows come and go, positions are only
        // known when the row is created: selection bindings, which a list-level subscription reaches
        // later by position, stay per row there
        const rowHasRanges = hasNestedConditionals || rep.nestedWhenElse.length > 0 || hasNestedRepeats;
        const mixedKeyProp = rep.trackByFn && !rowHasRanges ? keyProperty(rep.trackByFn) : null;
        if (staticInfo.mixedSignalItemBindings && staticInfo.mixedSignalItemBindings.length > 0) {
          for (let i = 0; i < staticInfo.mixedSignalItemBindings.length; i++) {
            const mb = staticInfo.mixedSignalItemBindings[i]!;
            const varName = `_m${i}`;
            // Navigation — check if an existing nav var points to the same path
            const pathKey = JSON.stringify(mb.path);
            let reuseVar: string | undefined;
            for (let j = 0; j < staticInfo.elementBindings.length; j++) {
              if (JSON.stringify(staticInfo.elementBindings[j]!.path) === pathKey) {
                reuseVar = navVarNames[j];
                break;
              }
            }
            if (reuseVar) {
              mixedNavStatements.push(`const ${varName} = ${reuseVar}`);
            } else if (mb.path.length === 0) {
              mixedNavStatements.push(`const ${varName} = _el`);
            } else {
              mixedNavStatements.push(`const ${varName} = ${pathToSiblingNav('_el', mb.path)}`);
            }
            const expr = inRow(rep, mb.expression);
            const selection =
              mb.type === 'attr' && mb.property
                ? matchSelectionBinding(expr, mb.outerSignalNames, mixedKeyProp, itemName)
                : null;
            if (selection) {
              // Fill on creation only (guarded, so an empty class skips the write); the list-level
              // subscription owns every later change, and a data update cannot change the value
              // because the row's key is constant
              mixedFillStatements.push(
                guardedWrite(guards.next(), (v) => attributeWrite(varName, mb, v), expr, mb.staticValue).fill,
              );
              selectionSubscriptions.push(
                buildSelectionSubscription(
                  rep.id,
                  i,
                  selection,
                  mb.path,
                  (target, value) => attributeWrite(target, mb, value),
                  cleanups,
                ),
              );
              continue;
            }
            let gw: GuardedWrite | undefined;
            if (mb.type === 'attr' && mb.property) {
              gw = guardedWrite(guards.next(), (v) => attributeWrite(varName, mb, v), expr, mb.staticValue);
            } else if (mb.type === 'text') {
              gw = guardedWrite(guards.next(), (v) => `${varName}.textContent = (${v}) ?? ''`, expr);
            } else if (mb.type === 'style' && mb.property) {
              gw = guardedWrite(guards.next(), (v) => `${varName}.style.setProperty('${mb.property}', ${v})`, expr);
            }
            if (gw) {
              mixedFillStatements.push(gw.fill);
              mixedUpdateStatements.push(gw.update);
              // Per-item subscription: re-evaluate the expression when an outer signal changes.
              // The row's item is captured by the row factory's closure: the per-row value. The guard
              // means a signal change that leaves this row's value alone costs no DOM write.
              for (const sigName of mb.outerSignalNames) {
                signalSubscriptions.push(`_cleanups.push(${sigName}.subscribe(() => { ${gw.update}; }, true))`);
              }
            }
          }
        }

        // Key function and empty template are handled inline below

        // Generate the inlined repeat setup
        const tplContentVar = `_tc_${rep.id}`;
        const anchorVar = `_a_${rep.id}`;
        const containerVar = `_ct_${rep.id}`;
        const reconcilerVar = `_rc_${rep.id}`;

        const tplContentLine = lines.length;
        lines.push(`    const ${tplContentVar} = ${templateId}.content.firstElementChild;`);
        anchorLine(anchorVar);
        lines.push(`    const ${containerVar} = ${anchorVar}.parentNode;`);
        // Partition item events into delegated (container listener) vs non-delegatable (per-item)
        const { delegatedByType: delegatedEventsByType, nonDelegatable: nonDelegatableEvents } = hasItemEvents
          ? partitionItemEvents(rep.itemEvents, staticInfo.eventElementPaths, rep, indexVar)
          : { delegatedByType: new Map<string, DelegatedEvent[]>(), nonDelegatable: [] as ItemEventBinding[] };

        // A row with ranges keeps each delegated element on the row (`_el.__eN`, set at creation),
        // because the delegated listener cannot find it by position later
        const capturedEvents = new Map<DelegatedEvent, string>();
        if (rowHasRanges) {
          for (const events of delegatedEventsByType.values()) {
            for (const evt of events) if (evt.path.length > 0) capturedEvents.set(evt, `__e${capturedEvents.size}`);
          }
        }
        // Build delegated listener code (emitted AFTER reconciler creation)
        const delegatedListenerStatements = buildDelegatedListenerStatements(
          delegatedEventsByType,
          containerVar,
          itemName,
          indexVar,
          capturedEvents,
        );
        // The row element holds its index for a delegated handler that reads it
        const delegatedReadsIndex = [...delegatedEventsByType.values()].some((events) =>
          events.some((evt) => expressionReferencesIdentifier(evt.handlerExpr, indexVar)),
        );

        // Handle non-delegatable events (e.g., .self modifier) with per-item listeners
        const { navStatements: eventNavStatements, addStatements: eventAddStatements } =
          buildNonDelegatableEventStatements(
            nonDelegatableEvents,
            staticInfo.eventElementPaths,
            staticInfo.elementBindings,
            navVarNames,
            rep,
            indexVar,
          );

        // Determine if we need to store item data on the element for delegation
        const useDelegation = delegatedEventsByType.size > 0;

        const repMountInfo = generateMountInfo(rep.id, '        ', rowScope, rep);
        const hasRepMounts = repMountInfo.cleanupExprs.length > 0;
        const hasSignalSubs = signalSubscriptions.length > 0;

        const updateParts = [
          ...updateStatements,
          ...commentUpdateStatements,
          ...mixedUpdateStatements,
          ...lateUpdateStatements,
        ];
        if (useDelegation) {
          updateParts.push(`_el.__d = ${itemName}`);
        }
        if (delegatedReadsIndex) updateParts.push(`_el.__i = ${indexVar}`);
        // Row-scoped signals for nested directives (see createRowRefRewriter in repeat-analysis)
        const rowSignalVars = rep.rowSignalVars ?? [];
        const hasIndexSignal = rowSignalVars.includes(`${indexVar}$`);
        // A list whose bindings read the index asks the reconciler to refresh rows that move
        const usesIndex =
          hasIndexSignal ||
          repMountInfo.readsIndex ||
          delegatedReadsIndex ||
          rep.itemEvents.some((e) => expressionReferencesIdentifier(e.handlerExpression, indexVar)) ||
          (!!rep.indexVar && rep.itemBindings.some((b) => expressionReferencesIdentifier(b.expression, rep.indexVar!)));
        // Children whose props read the row get the props for its new item
        updateParts.push(...repMountInfo.updates);
        for (const v of rowSignalVars) {
          updateParts.push(`${v}(${rowSignalValue(v)})`);
        }

        // A row that follows its item (see rowUpdate) has that subscription to end
        const needsCleanups =
          hasSignalSubs ||
          hasNestedConditionals ||
          hasNestedRepeats ||
          rep.nestedWhenElse.length > 0 ||
          hasRepMounts ||
          followsItem(updateParts);

        // Rows that need no cleanups (no per-row subscriptions, nested directives or child mounts)
        // are bound by a standalone function, so the reconciler can clone them in batches of
        // ROW_BATCH_SIZE and bind each cloned row; the single-row factory clones, binds and inserts.
        const batchRows = !needsCleanups;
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
              rep.itemBindings.some((b) => expressionReferencesIdentifier(b.expression, name)) ||
              rep.itemEvents.some((e) => expressionReferencesIdentifier(e.handlerExpression, name)),
          );
        const bindStart = lines.length;
        if (batchRows) {
          lines.push(`    const _bind_${rep.id} = (_el, ${itemName}, ${indexVar}) => {`);
        } else {
          lines.push(`    const ${reconcilerVar} = ${use(BIND_FN.KEYED_RECONCILER)}(${containerVar}, ${anchorVar},`);
          lines.push(`      (${itemName}, ${indexVar}, _ref) => {`);
          lines.push(`        const _el = _cloneNode.call(${tplContentVar}, true);`);
        }
        if (useDelegation) {
          lines.push(`        _el.__d = ${itemName};`);
        }
        if (delegatedReadsIndex) lines.push(`        _el.__i = ${indexVar};`);
        for (const [evt, prop] of capturedEvents)
          lines.push(`        _el.${prop} = ${pathToSiblingNav('_el', evt.path)};`);
        for (const v of rowSignalVars) {
          lines.push(`        const ${v} = ${use(BIND_FN.SIGNAL)}(${rowSignalValue(v)});`);
        }
        for (const navStmt of navStatements) {
          lines.push(`        ${navStmt};`);
        }
        // Nested conditionals (Step 14) and lists (Step 15): the row reaches each one's anchors from
        // `_el`. A directive that shows changes the row, so they are declared with the rest. Their
        // content is bound by the branch initializer, as at component level.
        const directiveCalls: string[] = [];
        for (const cond of rep.nestedConditionals) {
          directiveCalls.push(`        _cleanups.push(${whenCall(cond, rowScope)});`);
        }
        for (const we of rep.nestedWhenElse) {
          for (const call of whenElseCalls(we, rowScope)) directiveCalls.push(`        _cleanups.push(${call});`);
        }
        // A list inside the row is generated like any other list, its unsubscribes in the row's
        // cleanups
        const outerNames = [rep.itemVar, itemName, rep.indexVar, ...rowSignalVars].filter((n): n is string => !!n);
        for (const nr of rep.nestedRepeats) {
          const listLines: string[] = [];
          emitRepeat(nr, listLines, rowScope, '_cleanups', { lines: hoisted, outerNames });
          directiveCalls.push(...listLines.map((line) => `    ${line}`));
        }
        // The directives read the item and index through the row signals, except where they read the
        // item variable itself: a child's props, and an item that is a signal (`row()`, the
        // Signal<Signal<T>[]> pattern). That is the row factory's parameter, unless the source's name
        // is one the compiler keeps for itself (rowItemName): then it is declared under that name.
        if (rep.itemVar && rep.itemVar !== itemName && codeReferences(directiveCalls, rep.itemVar)) {
          lines.push(`        const ${rep.itemVar} = ${itemName};`);
        }
        lines.push(...rowScope.head);
        for (const navStmt of signalNavStatements) {
          lines.push(`        ${navStmt};`);
        }
        for (const navStmt of eventNavStatements) {
          lines.push(`        ${navStmt};`);
        }
        for (const navStmt of mixedNavStatements) {
          lines.push(`        ${navStmt};`);
        }
        if (guards.vars.length > 0) {
          lines.push(`        ${guards.declaration()}`);
        }
        const fillLine = lines.length;
        lines.push(`        ${fillStatements.join('; ')};`);
        if (commentFillStatements.length > 0) {
          lines.push(`        ${commentFillStatements.join('; ')};`);
        }
        if (signalFillStatements.length > 0) {
          lines.push(`        ${signalFillStatements.join('; ')};`);
        }
        if (mixedFillStatements.length > 0) {
          lines.push(`        ${mixedFillStatements.join('; ')};`);
        }
        if (lateFillStatements.length > 0) lines.push(`        ${lateFillStatements.join('; ')};`);
        if (eventAddStatements.length > 0) {
          lines.push(`        ${eventAddStatements.join('; ')};`);
        }
        if (!batchRows) {
          lines.push(`        _insertBefore.call(${containerVar}, _el, _ref);`);
        }
        for (const sl of repMountInfo.setupLines) {
          lines.push(sl);
        }
        if (needsCleanups) {
          lines.push(`        const _cleanups = [];`);
          for (const ce of repMountInfo.cleanupExprs) {
            lines.push(`        _cleanups.push(${ce});`);
          }
          for (const sub of signalSubscriptions) {
            lines.push(`        ${sub};`);
          }
        }
        lines.push(...directiveCalls);
        // The code the row keeps after it is created (its listeners, subscriptions and directives) reads the
        // row's item and index as they are now: the row's update assigns the new ones to the factory's
        // variables (and to the item's copy under the source's name), and the code reads those
        const kept = [...eventAddStatements, ...signalSubscriptions, ...repMountInfo.cleanupExprs, ...directiveCalls];
        const copy =
          rep.itemVar && rep.itemVar !== itemName && codeReferences(directiveCalls, rep.itemVar)
            ? rep.itemVar
            : undefined;
        const { update: rowUpdateFn, keeps, follow } = rowUpdate(updateParts, usesIndex, kept, copy);
        if (follow) {
          for (const line of follow.lines) lines.push(`        ${line}`);
          lines.push(`        _cleanups.push(${follow.cleanup});`);
        }
        if (copy) {
          const at = lines.indexOf(`        const ${copy} = ${itemName};`);
          if (at !== -1) lines[at] = `        let ${copy} = ${itemName};`;
        }
        // Lean rows: no per-row update closure. Guard state and lazily resolved text nodes live
        // on the managed record, and one update function per list re-navigates from the row
        // element. Rows with a mixed signal+item binding that is not lifted keep their closure, and so
        // do rows whose listeners read the item or index.
        const leanRows = batchRows && mixedUpdateStatements.length === 0 && !keeps;
        if (leanRows) {
          lines[fillLine] = `        ${leanFillStatements.join('; ')};`;
          const leanParts = [...leanUpdateStatements, ...leanCommentUpdateStatements];
          const usedByUpdate = (v: string): boolean => leanParts.some((s) => s.includes(recordField(v)));
          const fields = [
            ...guards.vars.filter(usedByUpdate).map((v) => `${v.slice(1)}: ${v}`),
            ...textVars.map((v) => `${v.slice(1)}: undefined`),
            ...commentVars.map((v) => `${v.slice(1)}: ${v}`),
          ];
          lines.push(
            `        return { el: _el, cleanups: ${use(BIND_FN.NO_CLEANUPS)}, value: ${itemName}, key: undefined${fields.length > 0 ? ', ' + fields.join(', ') : ''} };`,
          );
          lines.push(`    };`);
          if (useDelegation) leanParts.push(`_el.__d = ${itemName}`);
          if (delegatedReadsIndex) leanParts.push(`_el.__i = ${indexVar}`);
          lines.push(`    const _update_${rep.id} = (_m, ${itemName}, ${indexVar}) => {`);
          lines.push(`      const _el = _m.el;`);
          lines.push(`      ${leanParts.join('; ')};`);
          lines.push(`    };`);
        } else {
          lines.push(
            `        return { el: _el, cleanups: ${needsCleanups ? '_cleanups' : use(BIND_FN.NO_CLEANUPS)}, value: ${itemName},`,
          );
          lines.push(`          update: ${rowUpdateFn} };`);
        }
        if (batchRows) {
          if (!leanRows) lines.push(`    };`);
          const batchHelper = `${use(BIND_FN.BATCH_ROWS)}(${ROW_BATCH_SIZE}, ${tplContentVar}, _bind_${rep.id}${leanRows ? `, _update_${rep.id}` : ''})`;
          if (hoistRows) {
            // The template root, bind and update functions and batch helper move out of the outer row
            const bindLines = lines.splice(bindStart, lines.length - bindStart);
            const [tplLine] = lines.splice(tplContentLine, 1);
            hoist!.lines.push(tplLine!, ...bindLines, `    const _br_${rep.id} = ${batchHelper};`);
          }
          lines.push(`    const ${reconcilerVar} = ${use(BIND_FN.KEYED_RECONCILER)}(${containerVar}, ${anchorVar},`);
          lines.push(
            `      (${itemName}, ${indexVar}, _ref) => { const _el = _cloneNode.call(${tplContentVar}, true); const _m = _bind_${rep.id}(_el, ${itemName}, ${indexVar}); _insertBefore.call(${containerVar}, _el, _ref); return _m; },`,
          );
          lines.push(`    ${reconcilerArgs(rep, usesIndex, emit, hoistRows ? `_br_${rep.id}` : batchHelper)});`);
        } else {
          lines.push(`      },`);
          lines.push(`    ${reconcilerArgs(rep, usesIndex, emit)});`);
        }
        if (hoisted.length > 0) lines.splice(factoryStart, 0, ...hoisted);
        for (const sub of selectionSubscriptions) {
          lines.push(`    ${sub}`);
        }

        // Empty template handling (inlined by compiler — not in reconciler)
        emitListSource(rep, reconcilerVar, containerVar, anchorVar, lines, cleanups);
        // Emit delegated event listeners on the container (after reconciler is ready)
        for (const stmt of delegatedListenerStatements) {
          lines.push(`    ${stmt}`);
        }

        return;
      } else {
        // No-bindings path: template clone with no fill/update

        const templateId = `__tpl_${rep.id}`;
        staticTemplates.push(`  const ${templateId} = ${templateCall(staticInfo.staticHtml, rep.foreign, use)};`);

        const tplContentVar = `_tc_${rep.id}`;
        const anchorVar = `_a_${rep.id}`;
        const containerVar = `_ct_${rep.id}`;
        const reconcilerVar = `_rc_${rep.id}`;

        lines.push(`    const ${tplContentVar} = ${templateId}.content.firstElementChild;`);
        anchorLine(anchorVar);
        lines.push(`    const ${containerVar} = ${anchorVar}.parentNode;`);

        lines.push(`    const ${reconcilerVar} = ${use(BIND_FN.KEYED_RECONCILER)}(${containerVar}, ${anchorVar},`);
        lines.push(`      (${itemName}, ${indexVar}, _ref) => {`);
        lines.push(`        const _el = _cloneNode.call(${tplContentVar}, true);`);
        // Child component mounts inside repeat items (Step 7 + Step 10)
        const fbRepMountInfo = generateMountInfo(rep.id, '        ', rowScope, rep);
        // The row's signals: its children's props that are followed as they run read the row through them
        const fbRowSignals = rep.rowSignalVars ?? [];
        const fbUsesIndex = fbRepMountInfo.readsIndex || fbRowSignals.includes(`${indexVar}$`);
        lines.push(...rowScope.head);
        lines.push(`        _insertBefore.call(${containerVar}, _el, _ref);`);
        for (const v of fbRowSignals) {
          lines.push(`        const ${v} = ${use(BIND_FN.SIGNAL)}(${rowSignalValue(v)});`);
        }
        for (const sl of fbRepMountInfo.setupLines) {
          lines.push(sl);
        }
        const { update: fbUpdate, follow: fbFollow } = rowUpdate(
          [...fbRepMountInfo.updates, ...fbRowSignals.map((v) => `${v}(${rowSignalValue(v)})`)],
          fbUsesIndex,
          fbRepMountInfo.cleanupExprs,
        );
        for (const line of fbFollow?.lines ?? []) lines.push(`        ${line}`);
        const fbCleanups = [...fbRepMountInfo.cleanupExprs, ...(fbFollow ? [fbFollow.cleanup] : [])];
        lines.push(
          `        return { el: _el, cleanups: [${fbCleanups.join(', ')}], value: ${itemName}, update: ${fbUpdate} };`,
        );
        lines.push(`      },`);
        lines.push(`    ${reconcilerArgs(rep, fbUsesIndex, emit)});`);

        // Empty template handling (inlined)
        emitListSource(rep, reconcilerVar, containerVar, anchorVar, lines, cleanups);
        return;
      }
    }
  };

  // Nested initializer shared by when() content and whenElse branches
  /**
   * Where one level's binding code goes: the component's body, which pushes each cleanup into `_subs`, or
   * a branch initializer, which returns them. `statement` takes a line without its indent.
   */
  interface BindingSink {
    statement: (line: string) => void;
    cleanup: (expr: string) => void;
    repeat: (rep: RepeatBlock) => void;
  }

  /**
   * The code that binds one template's own bindings, branches, lists, events and child components, for the
   * component and for every branch: each bound node reached through `scope` before any code changes the
   * DOM, then the writes, subscriptions and directives in one order.
   */
  const emitBindings = (
    parts: {
      bindings: BindingInfo[];
      conditionals: ConditionalBlock[];
      whenElse: WhenElseBlock[];
      repeats: RepeatBlock[];
      events: EventBinding[];
      mounts: { cm: ChildMountInfo; globalIndex: number }[];
    },
    scope: NavScope,
    sink: BindingSink,
  ): void => {
    const ids = [...new Set(parts.bindings.map((b) => b.id))];
    const isText = (id: string) => parts.bindings.some((b) => b.id === id && b.type === 'text');
    // Elements first: a text node's path can then start from one of them. An element the scope reaches
    // directly (the component's `_ns[i]`) is named by a statement.
    for (const id of ids.filter((id) => !isText(id))) {
      const expr = scope.at(id, nodeVar(id));
      if (expr !== nodeVar(id)) sink.statement(`const ${nodeVar(id)} = ${expr};`);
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
        sink.statement(`${generateInitialValueCode(binding)};`);
      }
      for (const [signalName, signalBindings] of groupBindingsBySignal(bindings)) {
        sink.cleanup(generateConsolidatedSubscription(signalName, signalBindings));
      }
    };
    writeSimple(parts.bindings.filter((b): b is SimpleBinding => isSimpleBinding(b) && !late.includes(b)));
    // Expression bindings re-run whenever any of their signals change; the guard skips the DOM write when
    // the result is unchanged. They run once first: subscribe(…, true) skips the initial notification.
    parts.bindings.filter(isExpressionBinding).forEach((binding, idx) => {
      const write = expressionWrite({ ...binding, id: binding.id });
      if (!write) return;
      const updFn = `_upd_${binding.id}_${idx}`;
      const guard = `_pv_${binding.id}_${idx}`;
      const update = `() => { ${guardedWrite(guard, write, binding.expression).update}; }`;
      // An attribute that can be left out is in the template as the empty text, which its guard starts as: a
      // first value of undefined is then a change, and takes the attribute out
      const first = canLeaveOut(binding) ? `${guard} = ''` : guard;
      // Followed as it runs (TRACKED): the function is an effect's, whose first run is the first write
      if (binding.signalNames.includes(TRACKED)) {
        sink.statement(`let ${first};`);
        sink.cleanup(`${use(BIND_FN.TRACK)}(${update})`);
        return;
      }
      sink.statement(`let ${first}; const ${updFn} = ${update};`);
      sink.statement(`${updFn}();`);
      for (const sig of binding.signalNames) sink.cleanup(`${sig}.subscribe(${updFn}, true)`);
    });
    writeSimple(late.filter(isSimpleBinding));

    // A when() without an else-branch: its template is a full sub-template, with the initializer a branch has
    for (const cond of parts.conditionals) sink.cleanup(whenCall(cond, scope));
    for (const we of parts.whenElse) for (const call of whenElseCalls(we, scope)) sink.cleanup(call);
    for (const rep of parts.repeats) sink.repeat(rep);
    for (const line of buildEventListenerStatements(parts.events, scope)) sink.statement(line);
    // A ref in a branch is cleared when the branch hides
    if (scope !== top)
      for (const evt of parts.events) if (evt.ref) sink.cleanup(`() => { ${evt.handlerExpression}.el = null; }`);
    // Child components: mounted once, destroyed with the template around them
    for (const mount of parts.mounts) {
      const { setup, cleanups } = mountChild(mount, '', scope);
      for (const line of setup) sink.statement(line);
      for (const cleanup of cleanups) sink.cleanup(cleanup);
    }
  };

  const generateNestedInitializer = (
    bindings: BindingInfo[],
    nestedConds: ConditionalBlock[],
    nestedWE: WhenElseBlock[],
    nestedReps: RepeatBlock[],
    directiveId: string | undefined,
    nestedEvents: EventBinding[],
    template: string,
    foreign: ForeignRoot | undefined,
  ): string => {
    const initializer = (code: string): string =>
      foreign && hasElement(template) ? `${use(BIND_FN.FOREIGN_BRANCH)}(${code})` : code;
    const mounts = (directiveId && childMountsByDirective?.get(directiveId)) || [];
    if (
      bindings.length === 0 &&
      nestedConds.length === 0 &&
      nestedWE.length === 0 &&
      nestedReps.length === 0 &&
      nestedEvents.length === 0 &&
      mounts.length === 0
    ) {
      return initializer('() => []');
    }

    // Every node the branch binds is reached from the branch's first node, before any of the branch's
    // code changes the DOM
    const scope = branchScope(modelOf(template, foreign), '      ');
    const statements: string[] = [];
    const cleanups: string[] = [];
    emitBindings(
      {
        bindings,
        conditionals: nestedConds,
        whenElse: nestedWE,
        repeats: nestedReps,
        events: nestedEvents,
        mounts,
      },
      scope,
      {
        statement: (line) => statements.push(`      ${line}`),
        cleanup: (expr) => cleanups.push(`        ${expr},`),
        // A list's cleanups are its own, released by one entry
        repeat: (rep) => {
          const repLines: string[] = [];
          emitRepeat(rep, repLines, scope);
          statements.push(`      const _rsubs_${rep.id} = [];`, `      { const _subs = _rsubs_${rep.id};`);
          for (const line of repLines) statements.push(`  ${line}`);
          statements.push('      }');
          cleanups.push(`        () => { for (let i = 0; i < _rsubs_${rep.id}.length; i++) _rsubs_${rep.id}[i](); },`);
        },
      },
    );
    return initializer(
      ['(_c) => {', ...scope.head, ...statements, '      return [', ...cleanups, '      ];', '    }'].join('\n'),
    );
  };
  // Cached prototype methods for repeat block hot paths (avoids prototype chain lookup per call).
  // Lists inside when()/whenElse() branches use them too, so any list at any depth counts.
  let hasAnyRepeat = false;
  walkDirectives(
    { conditionals, whenElse: whenElseBlocks, repeats: repeatBlocks },
    {
      repeat: () => {
        hasAnyRepeat = true;
        return false;
      },
    },
  );

  // The component's own bindings, branches, lists, events and children
  emitBindings(
    {
      bindings: bindings.filter((b) => !b.isInsideConditional),
      conditionals,
      whenElse: whenElseBlocks,
      repeats: repeatBlocks,
      events: eventBindings.filter((evt) => !conditionalEventIds.has(evt.id)),
      mounts: topLevelChildMounts,
    },
    top,
    {
      statement: (line) => lines.push(`    ${line}`),
      cleanup: (expr) => lines.push(`    _subs.push(${expr});`),
      repeat: (rep) => emitRepeat(rep, lines, top),
    },
  );

  // Return cleanup function that unsubscribes all top-level subscriptions
  lines.push(`    return () => { for (let i = 0; i < _subs.length; i++) _subs[i](); };`);
  // The component's anchors are reached before any of its code changes the DOM
  lines.splice(1, 0, ...top.head);
  if (fragment) lines.splice(1 + top.head.length, 0, '    _ctx.place();');
  if (top.usesRoot()) lines.unshift(`    const _r = _ctx.root;`);

  const code = lines.join('\n');
  // attributeWrite's calls of the attribute helper
  for (const helper of [BIND_FN.ATTRIBUTE, BIND_FN.SELECT_VALUE]) if (code.includes(`${helper}(`)) helpers.add(helper);
  return { code, staticTemplates, helpers, elementList: top.used(), domPrototype: hasAnyRepeat };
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
  domPrototype = false,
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
  if (domPrototype) lines.push(`import { _cloneNode, _insertBefore } from ${q}${DOM_RUNTIME_SPECIFIER}${q};`);
  // `thane dev`: the file's signals are kept through hot updates by a helper no built app imports
  if (hotSignals) lines.push(`import { ${HOT_RUNTIME_HELPER.SIGNAL} } from ${q}${HOT_RUNTIME_SPECIFIER}${q};`);
  return lines.join('\n');
};
