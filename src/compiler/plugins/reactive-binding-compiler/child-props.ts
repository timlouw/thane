/**
 * A child's props that read a signal stay live.
 *
 * A component is called with its props where its parent's template mounts it, `${Label({ label: … })}`, and the
 * props object is built once. A prop whose value reads a signal is passed as a getter, so that the child reads
 * the value as it is now, and the signals it reads are passed beside it under the runtime's hidden key (`__pk`),
 * which the child's bindings that read a prop subscribe to (PROPS in binding-detection.ts):
 *
 *   Label({ label: count() > 5 ? 'big' : 'small' })
 *   → Label.__f(host, { get label() { return count() > 5 ? 'big' : 'small'; }, [__pk]: count })
 *
 * Two kinds of value cannot be passed so. One that is followed as it runs (TRACKED: `fmt(price())` with an
 * imported `fmt`) has no signals to name. One that reads the item or index of a list row around the call would
 * read the row's new item through the props the child already has (a row's variables are assigned its new item),
 * and the child would not hear of it. Either is kept in a signal of the parent's, written by an effect that reads
 * the rows through their signals, and the getter reads that signal (see mountChild in codegen.ts):
 *
 *   const _lv0_0 = __sig(), _lt0_0 = __track(() => { _lv0_0(fmt(price())); });
 *   Label.__f(host, { get label() { return _lv0_0(); }, [__pk]: _lv0_0 })
 *
 * What is passed as written: a prop that reads no signal, a function (it reads its signals when it runs), a
 * signal handed over (`{ count }`), and a template (a slot, whose own bindings follow what it reads). A value
 * that is spread (`...options()`), and props that are not written out (`Card(optionsOf(user()))`), cannot be
 * followed prop by prop: where one reads a signal, the child is mounted again when its props come out different
 * (`remounts`), as a child in a list row is for its row's new item.
 */

import ts from 'typescript';
import { BIND_FN, replaceReferences, type SourceEdit, applyEdits } from '../../utils/index.js';
import { extractSignalsFromExpression, TRACKED } from '../../utils/html-parser/index.js';
import type { RuntimeHelperName } from '../../../contracts/index.js';
import { itemRowSignals } from './repeat-analysis.js';
import type { LiveProp, RepeatBlock } from './types.js';

/** A child's props as its parent passes them */
export interface ChildProps {
  /** The props object, with the props that read a signal as getters and what they follow under the hidden key */
  props: string;
  /** The props that are followed as they run */
  live: LiveProp[];
  /** Whether a value the props spread, or props that are not written out, read a signal */
  remounts: boolean;
  /** The runtime helpers the props object names */
  helpers: RuntimeHelperName[];
}

/** Through what changes nothing of a value: parentheses, `!`, `as` and `satisfies` */
const bare = (node: ts.Expression): ts.Expression => {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }
  return node;
};

const holdsTemplate = (node: ts.Node): boolean =>
  ts.isTaggedTemplateExpression(node) || !!ts.forEachChild(node, (child) => holdsTemplate(child) || undefined);

/**
 * An expression that is followed as it runs, reading the item and index of the list rows around it (`rows`,
 * outermost first) through the rows' signals, each added to its list's row signals: `item$()` for the item,
 * `item$v()` for the value of an item that is a signal (`item()`), `index$()`. A name of an inner list shadows
 * the same name of an outer one. The expression itself where it reads no row.
 */
const throughRows = (expression: string, rows: readonly RepeatBlock[]): string => {
  const shadowed = new Set<string | undefined>();
  let out = expression;
  for (let k = rows.length - 1; k >= 0; k--) {
    const row = rows[k]!;
    const signals: string[] = [];
    if (!shadowed.has(row.itemVar)) {
      const item = itemRowSignals(out, row.itemVar);
      out = item.expression;
      signals.push(...item.signals);
    }
    if (row.indexVar && !shadowed.has(row.indexVar)) {
      const renamed = replaceReferences(out, row.indexVar, `${row.indexVar}$()`);
      if (renamed !== out) signals.push(`${row.indexVar}$`);
      out = renamed;
    }
    for (const signal of signals) {
      row.rowSignalVars ??= [];
      if (!row.rowSignalVars.includes(signal)) row.rowSignalVars.push(signal);
    }
    shadowed.add(row.itemVar).add(row.indexVar);
  }
  return out;
};

/**
 * A child call's props (`props`, the argument as written, with its templates compiled: `slots` are their places
 * among the properties) as the parent passes them, or undefined when they are passed as written. `rows` are the
 * list rows around the call, outermost first, and `name` starts the names of the signals the parent keeps.
 */
export const childProps = (
  props: string,
  slots: readonly number[],
  rows: readonly RepeatBlock[],
  name: string,
): ChildProps | undefined => {
  const source = ts.createSourceFile('__props.ts', `(${props})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const statement = source.statements[0];
  if (!statement || !ts.isExpressionStatement(statement) || !ts.isParenthesizedExpression(statement.expression)) {
    return undefined;
  }
  const object = statement.expression.expression;
  const text = (node: ts.Node): string => node.getText(source);
  // Props that are not written out. A value handed over by its name is passed as it is: the parent's own
  // props (`Card(props)`) are the object the parent was given, getters and all.
  if (!ts.isObjectLiteralExpression(object)) {
    return !ts.isIdentifier(bare(object)) && extractSignalsFromExpression(props).length > 0
      ? { props, live: [], remounts: true, helpers: [] }
      : undefined;
  }

  const edits: SourceEdit[] = [];
  const followed: string[] = [];
  const live: LiveProp[] = [];
  let remounts = false;
  // The parenthesis the props were parsed in is one character of the positions
  const at = (node: ts.Node): { start: number; end: number } => ({
    start: node.getStart(source) - 1,
    end: node.end - 1,
  });

  object.properties.forEach((property, index) => {
    if (ts.isSpreadAssignment(property)) {
      const spread = text(property.expression);
      // The parent's own props, spread, are read as they are now (a getter among them gives its value), and
      // count as a read of a signal
      remounts ||= extractSignalsFromExpression(spread).length > 0;
      return;
    }
    if (slots.includes(index)) return;
    // The value, as an expression to follow, and as one to write where the parent keeps it
    let read: string;
    let value: string;
    if (ts.isPropertyAssignment(property)) {
      const initializer = bare(property.initializer);
      if (ts.isFunctionLike(initializer) || ts.isIdentifier(initializer) || holdsTemplate(initializer)) return;
      read = value = text(property.initializer);
    } else if (ts.isGetAccessorDeclaration(property) && property.body) {
      // A getter the source writes itself is what a prop that reads a signal becomes: followed the same
      read = `function () ${text(property.body)}`;
      value = `(() => ${text(property.body)})()`;
    } else return;

    const signals = extractSignalsFromExpression(read);
    if (signals.length === 0) return;
    const key = text(property.name);
    const through = throughRows(value, rows);
    if (signals.includes(TRACKED) || through !== value) {
      const signal = `${name}_${live.length}`;
      live.push({ name: signal, expression: through });
      followed.push(signal);
      edits.push({ ...at(property), replacement: `get ${key}() { return ${signal}(); }` });
      return;
    }
    for (const signal of signals) if (!followed.includes(signal)) followed.push(signal);
    if (ts.isPropertyAssignment(property)) {
      edits.push({ ...at(property), replacement: `get ${key}() { return ${value}; }` });
    }
  });

  if (followed.length === 0) return remounts ? { props, live, remounts, helpers: [] } : undefined;
  const helpers: RuntimeHelperName[] = [BIND_FN.PROPS_KEY];
  if (followed.length > 1) helpers.push(BIND_FN.ANY);
  const follows = followed.length > 1 ? `${BIND_FN.ANY}(${followed.join(', ')})` : followed[0]!;
  // What the props follow goes after the last property, which is one of those found
  const last = at(object.properties[object.properties.length - 1]!);
  const entry = `, [${BIND_FN.PROPS_KEY}]: ${follows}`;
  const edit = edits.find((e) => e.end === last.end);
  if (edit) edit.replacement += entry;
  else edits.push({ start: last.end, end: last.end, replacement: entry });
  return { props: applyEdits(props, edits), live, remounts, helpers };
};
