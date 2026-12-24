/**
 * HTML Parser — Binding detection
 *
 * Finds signal bindings, events, and the when() and repeat() directives in parsed HTML.
 */

import type { AttributeInfo, HtmlElement, BindingInfo } from './types.js';
import * as ts from 'typescript/ast';
import { parseExpression } from '../../typescript.js';
import { WHEN_CONTENT_REGEX, REPEAT_REGEX, SIGNAL_EXPR_REGEX } from './types.js';
import { bare, isWrittenFunction, parseArrowFunction, propertyName, shorthandName } from '../ast-utils.js';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { BIND_PROPERTIES } from '../../../contracts/index.js';
import { closestName } from '../closest-name.js';
import { EVENT_MODIFIERS } from '../event-modifiers.js';
import { boundListenerKey } from '../template-markup.js';
import { foreignName } from './foreign-names.js';
import { readCharacterReferences } from './html-utils.js';
import { boundHandlerEvent, domEventMeant } from './handler-attributes.js';

/**
 * Shared argument parser for both when() and repeat() expressions.
 *
 * Parses a comma-separated argument list from a `${directive(` call: strings and template
 * literals are skipped whole by the expression scanner, and a comma splits only outside
 * every bracket.
 *
 * @param text - full text being parsed
 * @param startPos - position right after the opening paren of the directive
 * @returns parsed args and end position, or null if parsing fails
 */
function parseDirectiveArgs(text: string, startPos: number): { args: string[]; end: number } | null {
  let parenDepth = 1;
  let braceDepth = 0;
  let bracketDepth = 0;
  const args: string[] = [];
  let argStart = startPos;

  for (let pos = startPos; pos < text.length; pos++) {
    const char = text[pos];
    if (char === "'" || char === '"' || char === '`') {
      pos = literalEnd(text, pos);
      if (pos === -1) return null;
    } else if (char === '(') {
      parenDepth++;
    } else if (char === ')' && --parenDepth === 0) {
      const finalArg = text.slice(argStart, pos).trim();
      if (finalArg !== '') args.push(finalArg);
      return { args, end: text[pos + 1] === '}' ? pos + 2 : pos + 1 };
    } else if (char === '{') {
      braceDepth++;
    } else if (char === '}' && braceDepth > 0) {
      braceDepth--;
    } else if (char === '[') {
      bracketDepth++;
    } else if (char === ']' && bracketDepth > 0) {
      bracketDepth--;
    } else if (char === ',' && parenDepth === 1 && braceDepth === 0 && bracketDepth === 0) {
      args.push(text.slice(argStart, pos).trim());
      argStart = pos + 1;
    }
  }

  return null;
}

/** The markup of a directive's template argument, html`…` or a plain `…`; null for anything else */
function templateContent(arg: string): string | null {
  const match = /^(?:html)?`([\s\S]*)`$/.exec(arg.trim());
  return match ? match[1]! : null;
}

/**
 * Throws THANE015 for an event attribute's modifier the compiler does not know (`@click.prevnet`), with the one
 * it is close to, and for `.passive` with `.prevent`: a passive listener cannot prevent the default.
 */
const checkModifiers = (attribute: string, modifiers: readonly string[]): void => {
  for (const modifier of modifiers) {
    if (EVENT_MODIFIERS.includes(modifier)) continue;
    const near = modifier ? closestName(modifier, EVENT_MODIFIERS) : undefined;
    throw new TemplateError(
      ErrorCode.EVENT_MODIFIER,
      modifier
        ? `\`${attribute}\` has the modifier \`${modifier}\`, which is not an event modifier.`
        : `\`${attribute}\` has a \`.\` with no modifier after it.`,
      near
        ? `Write \`${attribute.replace(`.${modifier}`, `.${near}`)}\`.`
        : `Use one of the modifiers: ${EVENT_MODIFIERS.join(', ')}.`,
      attribute,
    );
  }
  if (modifiers.includes('passive') && modifiers.includes('prevent')) {
    throw new TemplateError(
      ErrorCode.EVENT_MODIFIER,
      `\`${attribute}\` asks a passive listener to prevent the default, which a passive listener cannot do.`,
      'Remove `.passive` or `.prevent`.',
      attribute,
    );
  }
};

/**
 * In a binding's list of signals: its expression calls a function the compiler cannot read (TemplateScope's
 * `callsUnseen`), so the names of the signals it reads are not known. The binding is followed as it runs, by the
 * runtime's `__track`. It stands alone in the list.
 */
export const TRACKED = '*';

/**
 * In a binding's list of signals: its expression reads a prop of the component (`props.label`, or the props
 * whole), whose value the parent may have passed as a getter over signals. It is the name of what the parent
 * handed over for the props to follow, which the component's binding function declares when a binding of its
 * lists it (see index.ts): the binding subscribes to it as to a signal.
 */
export const PROPS = '_pf';

/** A list of signals; one that holds TRACKED is TRACKED alone */
const signalList = (signals: string[]): string[] => (signals.includes(TRACKED) ? [TRACKED] : signals);

/** What the signal detector knows of the names a component's templates see (see template-scope.ts) */
export interface TemplateScope {
  /**
   * Whether the call runs a function whose body the compiler cannot read, so that only running it tells which
   * signals it reads: `fmt(price())` with `fmt` imported from another module
   */
  callsUnseen(call: ts.CallExpression): boolean;
  /**
   * What a call without arguments of `callee` reads, where the scope knows what the callee is: the name of a
   * signal to subscribe to (`price`, `store.price`), TRACKED, or null for no signal (`label.trim()`). Undefined
   * where it has nothing to say: a name alone is then a signal, and `props.count` a signal prop.
   */
  readOf(callee: ts.Expression): string | null | undefined;
  /**
   * Whether a call without arguments of the name alone, `${count()}`, binds the name as a signal: not when it
   * is a function the component declares, or what `readOf` says is not a signal to subscribe to by that name
   */
  isSignalName(name: string): boolean;
  /** Whether the name is a function the component declares (not a signal) */
  isFunction(name: string): boolean;
  /** The signals such a function reads, its helpers' included; TRACKED among them when it calls an unseen one */
  readsOf(name: string): string[];
  /**
   * Whether `node` is the component's props where a value is read from them: `props` in `props.label`, which is
   * not a prop that is called (`props.count()`, `props.format(n)`), or the props whole (`describe(props)`,
   * `{ ...props }`). Never in a scope without props (an exported fragment).
   */
  readsProp(node: ts.Node): boolean;
  /** Whether `node` is a property whose read runs code that may read signals: a getter, `get total() { … }` */
  readsGetter(node: ts.Node): boolean;
  /** Notes that a list of signals holds PROPS: the component's binding function then declares it */
  propsFollowed(): void;
  /** Whether the name is a ref the component declares (`const input = ref()`) */
  isRef(name: string): boolean;
  /**
   * Whether the name is a value the component or its file declares that is neither a signal, a function nor a
   * ref (`const found = items().find(…)`): `found?.()` reads a signal that may be missing
   */
  isValue(name: string): boolean;
}

/** The scope of the component being compiled; the component compiler sets it around its compile */
let templateScope: TemplateScope | undefined;

/** Set the scope the signal detector resolves names in, for the component being compiled (undefined after it) */
export const setTemplateScope = (scope: TemplateScope | undefined): void => {
  templateScope = scope;
};

const TESTS = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);
const COMPARES = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

/**
 * The first of the signals `read` that the expression also tests for being there, without its call:
 * `props.label && props.label()`, `label ? label() : ''`, `found != null ? found() : ''`. The test says the
 * signal may be missing, and the binding subscribes to it whatever the test finds.
 */
const testedForBeingThere = (root: ts.Node, read: ReadonlySet<string>): string | undefined => {
  let found: string | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined) return;
    if ((ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) && read.has(node.getText())) {
      let outer: ts.Node = node;
      while (ts.isParenthesizedExpression(outer.parent)) outer = outer.parent;
      const parent = outer.parent;
      const tested =
        (ts.isBinaryExpression(parent) &&
          ((parent.left === outer && TESTS.has(parent.operatorToken.kind)) ||
            COMPARES.has(parent.operatorToken.kind))) ||
        (ts.isConditionalExpression(parent) && parent.condition === outer) ||
        (ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken);
      if (tested) found = node.getText();
      return;
    }
    node.forEachChild(visit);
  };
  visit(root);
  return found;
};

/**
 * The signals an expression reads, by name: the binding subscribes to each. TRACKED alone when the expression
 * calls a function the compiler cannot read, or reads a signal through something that changes.
 */
export function extractSignalsFromExpression(expression: string): string[] {
  const signals: string[] = [];
  // The signals read by a call of their own name (`label()`, `props.label()`), which the binding subscribes to
  const called = new Set<string>();
  const sourceFile = parseExpression(expression);

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && templateScope?.callsUnseen(node)) signals.push(TRACKED);
    if (templateScope?.readsGetter(node)) signals.push(TRACKED);
    if (templateScope?.readsProp(node) && !signals.includes(PROPS)) signals.push(PROPS);
    // A function of the component is not a signal: the binding follows the signals it reads
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      templateScope?.isFunction(node.expression.text)
    ) {
      for (const signal of templateScope.readsOf(node.expression.text)) {
        if (!signals.includes(signal)) signals.push(signal);
      }
    } else if (ts.isCallExpression(node) && node.arguments.length === 0) {
      // `count()` reads a signal in scope; `props.count()` reads a signal passed as a prop
      const callee = node.expression;
      const prop =
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === 'props' &&
        ts.isIdentifier(callee.name)
          ? `props.${callee.name.text}`
          : undefined;
      // `found?.()` on a value that may be missing, and `props.label?.()` on a prop that may not be passed:
      // the binding would subscribe to a signal that is not there
      const missing = !node.questionDotToken
        ? undefined
        : ts.isIdentifier(callee)
          ? templateScope?.isValue(callee.text)
            ? callee.text
            : undefined
          : prop;
      if (missing) {
        throw new TemplateError(
          ErrorCode.MAYBE_MISSING_SIGNAL,
          `\`${missing}?.()\` reads a signal that may be missing, and a binding cannot follow a signal that is not there.`,
          `Read it inside \`when(${missing}, (s) => html\`…\${s()}…\`)\`, which binds the branch only while there is one.`,
          `${missing}?.()`,
        );
      }
      const read = templateScope?.readOf(callee);
      const signalName = read !== undefined ? read : ts.isIdentifier(callee) ? callee.text : prop;
      if (signalName != null && !signals.includes(signalName)) {
        signals.push(signalName);
      }
      if (signalName != null && signalName === callee.getText()) called.add(signalName);
    }

    node.forEachChild(visit);
  };

  visit(sourceFile);
  const tested = called.size > 0 ? testedForBeingThere(sourceFile, called) : undefined;
  if (tested !== undefined) {
    throw new TemplateError(
      ErrorCode.MAYBE_MISSING_SIGNAL,
      `\`${tested}\` is tested and then read as \`${tested}()\`: a signal that may be missing, which a binding cannot follow.`,
      `Read it inside \`when(${tested}, (s) => html\`…\${s()}…\`)\`, which binds the branch only while there is one.`,
      tested,
    );
  }
  const list = signalList(signals);
  if (list.includes(PROPS)) templateScope?.propsFollowed();
  return list;
}

/** Whether the character at `pos` is escaped: an odd run of backslashes before it (`\${` is text). */
export function isEscaped(text: string, pos: number): boolean {
  let i = pos;
  while (i > 0 && text[i - 1] === '\\') i--;
  return (pos - i) % 2 === 1;
}

/** The template with every `${…}` expression removed, nested template literals included. */
export function stripTemplateExpressions(value: string): string {
  let out = '';
  let last = 0;
  for (const span of findTemplateExpressions(value)) {
    out += value.slice(last, span.start);
    last = span.end;
  }
  return out + value.slice(last);
}

/**
 * End (exclusive) of the `${…}` that starts at `start`, or -1 when it is not closed. The one
 * expression scanner: braces count in code only, so a brace inside a string or a nested
 * template literal (whose own `${…}` are scanned the same way, at any depth) never ends it.
 */
export function templateExpressionEnd(text: string, start: number): number {
  let depth = 0;
  for (let i = start + 2; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') depth++;
    else if (ch === '}' && depth-- === 0) return i + 1;
    else if (ch === '"' || ch === "'" || ch === '`') {
      i = literalEnd(text, i);
      if (i === -1) return -1;
    }
  }
  return -1;
}

/** Index of the quote that closes the string or template literal opened at `start`, or -1. */
function literalEnd(text: string, start: number): number {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') i++;
    else if (ch === quote) return i;
    else if (quote === '`' && ch === '$' && text[i + 1] === '{') {
      i = templateExpressionEnd(text, i) - 1;
      if (i < 0) return -1;
    }
  }
  return -1;
}

export function findTemplateExpressions(
  value: string,
): Array<{ start: number; end: number; expression: string; full: string }> {
  const results: Array<{ start: number; end: number; expression: string; full: string }> = [];
  let searchPos = 0;
  let start: number;

  while ((start = value.indexOf('${', searchPos)) !== -1) {
    const end = isEscaped(value, start) ? -1 : templateExpressionEnd(value, start);
    if (end === -1) {
      searchPos = start + 2;
      continue;
    }
    const expression = value.substring(start + 2, end - 1).trim();
    results.push({ start, end, expression, full: value.substring(start, end) });
    searchPos = end;
  }

  return results;
}

type TemplateExpressionSpan = { start: number; end: number; expression: string; full: string };

interface StyleDeclaration {
  property: string;
  /** Range of the declaration's value inside the attribute value, surrounding whitespace excluded */
  valueStart: number;
  valueEnd: number;
  /** The `${…}` expressions that sit inside the value */
  expressions: TemplateExpressionSpan[];
}

/**
 * Split an inline style into its declarations. Expressions are masked first, so a `;` or
 * `:` inside `${a() ? 'x' : 'y'}` never ends a declaration or names a property; `;` inside
 * parentheses or quotes (`url(data:…;base64,…)`) is ignored the same way.
 */
function splitStyleDeclarations(styleValue: string, expressions: TemplateExpressionSpan[]): StyleDeclaration[] {
  const masked = styleValue.split('');
  for (const expr of expressions) {
    for (let i = expr.start; i < expr.end; i++) masked[i] = '';
  }

  const declarations: StyleDeclaration[] = [];
  const pushDeclaration = (start: number, end: number): void => {
    let colon = -1;
    for (let i = start; i < end; i++) {
      if (masked[i] === ':') {
        colon = i;
        break;
      }
    }
    if (colon === -1) return;
    const property = masked.slice(start, colon).join('').trim();
    if (!/^[\w-]+$/.test(property)) return;

    let valueStart = colon + 1;
    let valueEnd = end;
    while (valueStart < valueEnd && /\s/.test(styleValue[valueStart]!)) valueStart++;
    while (valueEnd > valueStart && /\s/.test(styleValue[valueEnd - 1]!)) valueEnd--;
    declarations.push({
      property,
      valueStart,
      valueEnd,
      expressions: expressions.filter((e) => e.start >= valueStart && e.end <= valueEnd),
    });
  };

  let declStart = 0;
  let parenDepth = 0;
  let quote = '';
  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i]!;
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === ';' && parenDepth === 0) {
      pushDeclaration(declStart, i);
      declStart = i + 1;
    }
  }
  pushDeclaration(declStart, masked.length);
  return declarations;
}

/**
 * `${when(condition, then, otherwise?)}` in content: the condition and the two templates (an else-branch left out
 * is empty). Each template is html`…` or a plain template literal; a fragment, a child component call and an
 * arrow `(value) => html`…`` were turned into one before the parser reads the text.
 */
function parseWhenContentExpression(
  text: string,
  startPos: number,
): {
  end: number;
  condition: string;
  thenTemplate: string;
  elseTemplate: string;
  signals: string[];
} | null {
  const argsStart = startPos + '${when('.length;
  const parsed = parseDirectiveArgs(text, argsStart);
  if (!parsed) return null;

  const args = parsed.args.filter((a) => a.trim() !== '');
  const written = text.slice(startPos, parsed.end);
  if (args.length === 1) {
    throw new TemplateError(
      ErrorCode.WHEN_ARGUMENTS,
      `\`${snippet(written)}\` has a condition and no template to show.`,
      'Give it the template it shows: `${when(open(), html`<p>Open</p>`)}`.',
      written,
    );
  }
  if (args.length > 3) {
    throw new TemplateError(
      ErrorCode.WHEN_ARGUMENTS,
      `\`${snippet(written)}\` gives \`when()\` ${args.length} arguments, and it takes a condition and one or two templates.`,
      'Write `when(condition, html`…`, html`…`)`: the second template shows while the condition is false.',
      written,
    );
  }
  const condition = args[0]!;
  const branches = args.slice(1).map(templateContent);
  const notTemplate = branches.findIndex((branch) => branch === null);
  if (notTemplate !== -1) {
    throw new TemplateError(
      ErrorCode.WHEN_ARGUMENTS,
      `\`when()\`'s ${notTemplate === 0 ? 'second' : 'third'} argument, \`${snippet(args[notTemplate + 1]!)}\`, is not a template.`,
      "Make it an `html` template, a fragment, a component call, or a function `(value) => html`…`` of the condition's value.",
      written,
    );
  }
  const thenTemplate = branches[0]!;
  const elseTemplate = branches[1] ?? '';
  const signals = extractSignalsFromExpression(condition);

  return {
    end: parsed.end,
    condition,
    thenTemplate,
    elseTemplate,
    signals,
  };
}

const REPEAT_OPTIONS_FIX =
  "Write the options in the call: `repeat(items, row, { key: 'id', empty: html`<li>None</li>` })`.";

/**
 * A repeat()'s row: an arrow function of the item and its index, written in the call, that returns the row's
 * template. The compiler reads the template there and names the row's code by the two parameters, so any other
 * way of writing the row is THANE010.
 */
function parseRepeatRow(
  row: string,
  written: string,
): { itemVar: string; indexVar?: string | undefined; body: string } {
  const fail = (problem: string, fix: string): never => {
    throw new TemplateError(ErrorCode.REPEAT_ARGUMENTS, problem, fix, written);
  };
  const arrow = parseArrowFunction(row);
  if (!arrow) {
    return fail(
      `\`repeat()\`'s row, \`${snippet(row)}\`, is not an arrow function, and the compiler reads a row's template in the call.`,
      'Write the row in the call: `repeat(items(), (item) => html`<li>${item.name}</li>`)`.',
    );
  }
  if (arrow.isBlockBody) {
    return fail(
      `\`repeat()\`'s row has a body in braces, \`${snippet(arrow.body)}\`, and a row returns its template directly.`,
      'Write the template after the arrow, `(item) => html`…``, and work a value out in a function the template calls.',
    );
  }
  if (arrow.parameters.length > 2) {
    return fail(
      `\`repeat()\`'s row has ${arrow.parameters.length} parameters, \`(${snippet(arrow.params)})\`, and a row is given two: the item and its index.`,
      'Write `(item, index) => …`.',
    );
  }
  for (const parameter of arrow.parameters) {
    if (parameter.name) continue;
    if (parameter.property) {
      fail(
        `\`${snippet(parameter.text)}\` takes the item of a \`repeat()\` row apart, and a row's parameters are plain names: the item, then its index.`,
        `Write \`(item) => …\` and read \`item.${snippet(parameter.property, 40)}\` in the row.`,
      );
    }
    fail(
      `\`${snippet(parameter.text)}\` is a parameter of a \`repeat()\` row, and a row's parameters are plain names: the item, then its index.`,
      "Write `(item) => …` or `(item, index) => …`: the item has the type of the list's items.",
    );
  }
  const [item, index] = arrow.parameters;
  // A row function without a parameter reads no item: its rows are given a name no template can read
  return { itemVar: item?.name ?? '_item', indexVar: index?.name, body: arrow.body.trim() };
}

/**
 * A `repeat()` key as the function of the item it stands for: a property's name becomes `(_k) => _k.name`, and a
 * function or a variable is as written. Undefined for anything else, which is no key.
 */
export const repeatKeyFunction = (value: ts.Expression, file: ts.SourceFile): string | undefined => {
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) {
    return /^[A-Za-z_$][\w$]*$/.test(value.text)
      ? `(_k) => _k.${value.text}`
      : `(_k) => _k[${JSON.stringify(value.text)}]`;
  }
  if (isWrittenFunction(value) || ts.isIdentifier(value)) return value.getText(file);
  return undefined;
};

/**
 * A repeat()'s options, `{ key, empty }`: the key as a function of the item (see repeatKeyFunction), and the
 * empty template's markup. Anything else in the third argument is THANE010.
 */
function parseRepeatOptions(options: string, written: string): { trackByFn?: string; emptyTemplate?: string } {
  const fail = (problem: string, fix: string): never => {
    throw new TemplateError(ErrorCode.REPEAT_ARGUMENTS, problem, fix, written);
  };
  const file = parseExpression(options);
  const statement = file.statements[0];
  const object = statement && ts.isExpressionStatement(statement) ? bare(statement.expression) : undefined;
  if (!object || !ts.isObjectLiteralExpression(object) || file.statements.length !== 1) {
    return fail(
      `\`repeat()\`'s third argument, \`${snippet(options)}\`, is not an object of options.`,
      REPEAT_OPTIONS_FIX,
    );
  }
  const result: { trackByFn?: string; emptyTemplate?: string } = {};
  for (const property of object.properties) {
    const name = propertyName(property);
    // `key: …`, or a shorthand `{ key }` of a variable holding it
    const value = ts.isPropertyAssignment(property)
      ? property.initializer
      : ts.isShorthandPropertyAssignment(property)
        ? shorthandName(property)
        : undefined;
    if (!name || !value) {
      fail(
        `\`${snippet(property.getText(file))}\` is not written as an option of \`repeat()\`.`,
        'Write each option as a property: `key: …` or `empty: …`.',
      );
      continue;
    }
    if (name === 'key') {
      result.trackByFn =
        repeatKeyFunction(value, file) ??
        fail(
          `\`repeat()\`'s key, \`${snippet(value.getText(file))}\`, is neither a property name nor a function of the item.`,
          "Write `key: 'id'` or `key: (item) => item.id`.",
        );
    } else if (name === 'empty') {
      const markup = templateContent(value.getText(file));
      if (markup === null) {
        fail(
          `\`repeat()\`'s \`empty\`, \`${snippet(value.getText(file))}\`, is not a template.`,
          'Write it as one element: `empty: html`<li>None</li>``.',
        );
      }
      result.emptyTemplate = markup!;
    } else {
      fail(`\`${snippet(name)}\` is not an option of \`repeat()\`.`, 'Use `key` and `empty`, the two options it has.');
    }
  }
  return result;
}

function parseRepeatExpression(
  text: string,
  startPos: number,
): {
  end: number;
  itemsExpression: string;
  itemVar: string;
  indexVar?: string | undefined;
  itemTemplate: string;
  componentRow: BindingInfo['componentRow'];
  emptyTemplate?: string | undefined;
  trackByFn?: string | undefined;
  signals: string[];
} | null {
  const argsStart = startPos + '${repeat('.length;
  const parsed = parseDirectiveArgs(text, argsStart);
  if (!parsed) return null;

  const filteredArgs = parsed.args.filter((a) => a.trim() !== '');

  const written = text.slice(startPos, parsed.end);
  if (filteredArgs.length < 2) {
    throw new TemplateError(
      ErrorCode.REPEAT_ARGUMENTS,
      `\`${snippet(written)}\` has no row to show for each item.`,
      'Give it the list and the row: `${repeat(items(), (item) => html`<li>${item.name}</li>`)}`.',
      written,
    );
  }
  if (filteredArgs.length > 3) {
    throw new TemplateError(
      ErrorCode.REPEAT_ARGUMENTS,
      `\`repeat()\` is given ${filteredArgs.length} arguments, and it takes three: the items, the row and its options.`,
      REPEAT_OPTIONS_FIX,
      written,
    );
  }

  const itemsExpression = filteredArgs[0]!;
  const { itemVar, indexVar, body } = parseRepeatRow(filteredArgs[1]!, written);

  // A row is a template, or a child component call: `(item) => Card({ item })`
  const template = templateContent(body);
  const call = template === null ? /^\s*([A-Za-z_$][\w$]*)\((.*)\)\s*$/s.exec(body) : null;

  const { emptyTemplate, trackByFn } = filteredArgs[2]
    ? parseRepeatOptions(filteredArgs[2], written)
    : { emptyTemplate: undefined, trackByFn: undefined };

  const signals = extractSignalsFromExpression(itemsExpression);

  return {
    end: parsed.end,
    itemsExpression,
    itemVar,
    indexVar,
    itemTemplate: template ?? body,
    componentRow: call ? { componentName: call[1]!, propsExpression: call[2]!.trim() || '{}' } : undefined,
    emptyTemplate,
    trackByFn,
    signals,
  };
}

/** Options for controlling binding detection behaviour */
export interface BindingDetectionOptions {
  /** When true, create bindings for non-signal expressions (e.g. product.image).
   *  Only appropriate for component-level templates (module scope). */
  detectNonSignalBindings?: boolean;
  /** The element the template stands in: for a directive's template, the one of the template around it */
  within?: HtmlElement | undefined;
}

export function findBindingsInText(
  text: string,
  textStart: number,
  parent: HtmlElement | null,
  bindings: BindingInfo[],
  options?: BindingDetectionOptions,
): void {
  if (!parent) return;

  const complexExprPositions: Array<{ start: number; end: number }> = [];

  const repeatRegex = REPEAT_REGEX();
  let repeatMatch: RegExpExecArray | null;

  while ((repeatMatch = repeatRegex.exec(text)) !== null) {
    const startPos = repeatMatch.index;
    const parsed = isEscaped(text, startPos) ? null : parseRepeatExpression(text, startPos);
    if (parsed) {
      complexExprPositions.push({ start: startPos, end: parsed.end });

      bindings.push({
        element: parent,
        type: 'repeat',
        signalName: parsed.signals[0] || '',
        signalNames: parsed.signals,
        expressionStart: textStart + startPos,
        expressionEnd: textStart + parsed.end,
        fullExpression: text.substring(startPos, parsed.end),
        itemsExpression: parsed.itemsExpression,
        itemVar: parsed.itemVar,
        indexVar: parsed.indexVar,
        itemTemplate: parsed.itemTemplate,
        componentRow: parsed.componentRow,
        emptyTemplate: parsed.emptyTemplate,
        trackByFn: parsed.trackByFn,
      });
    }
  }

  // A conditional in content. One inside a list's row, or inside another conditional's templates, is its
  // template's own, so the scan steps over them.
  const repeatRanges = [...complexExprPositions];
  const whenRegex = WHEN_CONTENT_REGEX();
  let whenMatch: RegExpExecArray | null;

  while ((whenMatch = whenRegex.exec(text)) !== null) {
    const startPos = whenMatch.index;
    if (repeatRanges.some((r) => startPos > r.start && startPos < r.end)) continue;
    const parsed = isEscaped(text, startPos) ? null : parseWhenContentExpression(text, startPos);
    if (parsed) {
      complexExprPositions.push({ start: startPos, end: parsed.end });
      whenRegex.lastIndex = parsed.end;

      bindings.push({
        element: parent,
        type: 'whenElse',
        signalName: parsed.signals[0] || '',
        signalNames: parsed.signals,
        expressionStart: textStart + startPos,
        expressionEnd: textStart + parsed.end,
        fullExpression: text.substring(startPos, parsed.end),
        jsExpression: parsed.condition,
        thenTemplate: parsed.thenTemplate,
        elseTemplate: parsed.elseTemplate,
      });
    }
  }

  // Where the text's own `${…}` open. One inside another's template literal (`${n() === 1 ? 'item' : `${n()} items`}`)
  // is part of that expression, and no binding of its own
  const ownExpressions = new Set<number>();
  for (let from = 0, open: number; (open = text.indexOf('${', from)) !== -1;) {
    const end = isEscaped(text, open) ? -1 : templateExpressionEnd(text, open);
    if (end !== -1) ownExpressions.add(open);
    from = end === -1 ? open + 2 : end;
  }

  const signalExprRegex = SIGNAL_EXPR_REGEX();
  let match: RegExpExecArray | null;

  // Track bare signal binding positions so we skip them for complex expression detection
  const bareSignalPositions: Array<{ start: number; end: number }> = [];

  while ((match = signalExprRegex.exec(text)) !== null) {
    const pos = match.index;
    const insideComplex = complexExprPositions.some((cp) => pos >= cp.start && pos < cp.end);
    if (insideComplex || !ownExpressions.has(pos)) continue;

    const signalName = match[1];
    // A function is an expression: the loop below follows the signals it reads
    if (!signalName || (templateScope && !templateScope.isSignalName(signalName))) continue;

    bareSignalPositions.push({ start: pos, end: pos + match[0].length });

    bindings.push({
      element: parent,
      type: 'text',
      signalName,
      expressionStart: textStart + match.index,
      expressionEnd: textStart + match.index + match[0].length,
      fullExpression: match[0],
    });
  }

  // ── Complex expression text bindings ──
  // Detect ${expr} interpolations that contain signal calls but aren't bare ${sig()}.
  // Examples: ${count() + 1}, ${isActive() ? 'Yes' : 'No'}, ${a() + b()}
  // A `${` inside a when/repeat/bare-signal range is stepped over, not the whole `${…}` it
  // opens: a directive's range ends at its `)`, and an expression after that is still reached.
  const allSkipRanges = [...complexExprPositions, ...bareSignalPositions];
  let searchPos = 0;
  let dollarIdx: number;
  while ((dollarIdx = text.indexOf('${', searchPos)) !== -1) {
    const insideSkipRange = allSkipRanges.some((r) => dollarIdx >= r.start && dollarIdx < r.end);
    const end = insideSkipRange || isEscaped(text, dollarIdx) ? -1 : templateExpressionEnd(text, dollarIdx);
    if (end === -1) {
      searchPos = dollarIdx + 2;
      continue;
    }

    const exprContent = text.substring(dollarIdx + 2, end - 1); // inner expression (without ${ and })
    const signals = extractSignalsFromExpression(exprContent);
    // A non-signal expression (e.g. prop access like product.title) is a static expression binding
    if (signals.length > 0 || (options?.detectNonSignalBindings && exprContent.trim())) {
      bindings.push({
        element: parent,
        type: 'text',
        signalName: signals[0] ?? '',
        signalNames: signals,
        expressionStart: textStart + dollarIdx,
        expressionEnd: textStart + end,
        fullExpression: text.substring(dollarIdx, end),
        jsExpression: exprContent,
      });
    }

    searchPos = end;
  }
}

/** Whether a `${…}` alone in a tag is a `when()` call */
export const isWhenInTag = (text: string): boolean => /^\$\{\s*when\(/.test(text);

/** The longest line a fix writes out: with `Write` before it, the sentence stays within a diagnostic's 160 characters */
const LINE_MAX = 150;

/**
 * THANE016 for a `${when(…)}` in an element's tag: a conditional goes in content, around the element it shows.
 * The fix is the line to write for this element, `${when(condition, html`<p>…</p>`)}`: with the element whole
 * where the line has room for it, and with its tags around `…` where it has not.
 */
export const whenInTagError = (
  element: HtmlElement,
  value: { text: string; start: number; end: number },
  html: string,
): TemplateError => {
  const args = parseDirectiveArgs(value.text, value.text.indexOf('(') + 1)?.args.filter((arg) => arg.trim() !== '');
  const end = element.closeTagEnd || (element.isSelfClosing || element.isVoid ? element.openTagEnd : 0);
  // The element as it is written without the directive, on one line
  const without = (to: number): string =>
    (html.slice(element.tagStart, value.start).replace(/\s+$/, '') + html.slice(value.end, to))
      .replace(/\s+/g, ' ')
      .trim();
  let line = '';
  if (args?.length === 1 && end !== 0) {
    const condition = snippet(args[0]!);
    const room = LINE_MAX - `\${when(${condition}, html\`\`)}`.length;
    const whole = without(end);
    const closeTag = element.closeTagEnd > element.openTagEnd ? `</${element.tagName}>` : '';
    const cut = snippet(without(element.openTagEnd), room - closeTag.length - 1);
    const shown = whole.length <= room ? whole : `${cut}${cut.endsWith('…') ? '' : '…'}${closeTag}`;
    line = `\${when(${condition}, html\`${shown}\`)}`;
  }
  return new TemplateError(
    ErrorCode.TAG_VALUE,
    `\`${snippet(value.text)}\` is in the tag of \`<${element.tagName}>\`, and a conditional goes in content, around the element it shows.`,
    line ? `Write \`${line}\`.` : 'Write it around the element: `${when(open(), html`<p>Open</p>`)}`.',
    value.text,
  );
};

/** Whether an element is a field that text is typed into */
const isTextField = (element: HtmlElement): boolean =>
  element.tagName === 'textarea' ||
  (element.tagName === 'input' &&
    !/^(?:checkbox|radio|file|range|color)$/i.test(element.attributes.get('type')?.value ?? ''));

/**
 * THANE017 for a `class` with a `${…}` beside a `class:name`: each write of the attribute is the whole of it, so it
 * takes away the class the other one added. The fix is the one attribute, written out.
 */
const checkOneClass = (element: HtmlElement, value: string): void => {
  if (!value.includes('${')) return;
  const toggles = [...element.attributes.values()].filter((attr) => attr.name.startsWith('class:'));
  if (toggles.length === 0) return;
  const each = toggles.map(
    ({ name, value: condition }) => `\${${condition.trim().slice(2, -1).trim()} ? '${name.slice(6)}' : ''}`,
  );
  throw new TemplateError(
    ErrorCode.DIRECTIVE_ATTRIBUTE,
    `\`class\` and \`${snippet(toggles[0]!.name, 30)}\` are both bound on \`<${snippet(element.tagName, 20)}>\`, and each write of \`class\` removes the other's.`,
    `Write one: \`${snippet(`class="${[value.trim(), ...each].join(' ')}"`, 110)}\`.`,
    toggles[0]!.name,
  );
};

/** What is written on each radio of a group */
const RADIO_FIX =
  "Write `checked=${size() === 's'} @change=${size('s')}` on each radio, with one signal for the group.";

/**
 * THANE017 for a two-way binding of an `<input>` that is not the one of its type. Of a group of radios the browser
 * tells the one that is chosen, and not the one that no longer is, so a signal for each would stay `true`; and the
 * `value` of a radio or a checkbox is what it stands for, not what the user does.
 */
const checkBoundInput = (element: HtmlElement, name: string): void => {
  const type = element.attributes.get('type')?.value.toLowerCase();
  const property = (BIND_PROPERTIES as readonly string[]).includes(name) ? name : undefined;
  if (!property || (type !== 'radio' && type !== 'checkbox') || element.tagName.toLowerCase() !== 'input') return;
  if (type === 'checkbox' && property === 'checked') return;
  const bound = [...element.attributes].some(
    ([key, { value }]) => key.endsWith(' bind') && value.includes(`.${property})`),
  );
  if (!bound) return;
  throw new TemplateError(
    ErrorCode.DIRECTIVE_ATTRIBUTE,
    type === 'radio'
      ? `\`bind:${property}\` on a radio button: a browser says which one of a group is chosen, and not which one no longer is.`
      : `\`bind:value\` on a checkbox binds what the box stands for, and not whether it is checked.`,
    type === 'radio' ? RADIO_FIX : 'Write `bind:checked=${signal}`.',
    `bind:${property}`,
  );
};

/**
 * An attribute's value with static text and `${…}` as the template literal that writes it. A script writes the text
 * as it is, where a browser reads `&amp;` in markup as `&`, so its character references are read here.
 */
export const valueLiteral = (value: string, expressions: readonly TemplateExpressionSpan[]): string => {
  let written = '';
  let from = 0;
  for (const { full } of expressions) {
    const at = value.indexOf(full, from);
    written += readCharacterReferences(value.slice(from, at)) + full;
    from = at + full.length;
  }
  return `\`${written}${readCharacterReferences(value.slice(from))}\``;
};

/**
 * An element's attributes in the order their bindings write them. A two-way binding writes its signal before the
 * element's own handler for the event runs, wherever in the tag each is written: the handler reads the value that
 * was typed. `value` comes last: a range takes one within the `min` and `max` it has by then.
 */
export const attributesInOrder = (element: HtmlElement): Set<AttributeInfo> => {
  const inOrder = new Set<AttributeInfo>();
  for (const attr of element.attributes.values()) {
    const bound = element.attributes.get(boundListenerKey(attr.name));
    if (bound) inOrder.add(bound);
    inOrder.add(attr);
  }
  const value = element.attributes.get('value');
  if (value && inOrder.delete(value)) inOrder.add(value);
  return inOrder;
};

/** Adds the bindings of an element's attributes to `bindings`, and gives what is wrong with each attribute that has none */
export function findBindingsInAttributes(
  element: HtmlElement,
  bindings: BindingInfo[],
  options?: BindingDetectionOptions,
): TemplateError[] {
  /** A value that is one `${…}`: a bare `${sig()}` binds the signal by name, anything else as an expression. */
  const pushExpressionBinding = (
    type: 'attr' | 'style',
    property: string,
    expr: TemplateExpressionSpan,
    offset: number,
  ): void => {
    const signals = extractSignalsFromExpression(expr.expression);
    if (signals.length === 0 && !options?.detectNonSignalBindings) return;
    const bareMatch = signals.length > 0 ? expr.expression.match(/^\s*(\w+)\(\)\s*$/) : null;
    const bareSignal = bareMatch && (!templateScope || templateScope.isSignalName(bareMatch[1]!)) ? bareMatch : null;
    bindings.push({
      element,
      type,
      signalName: bareSignal?.[1] ?? signals[0] ?? '',
      ...(bareSignal ? {} : { signalNames: signals, jsExpression: expr.expression }),
      property,
      expressionStart: offset + expr.start,
      expressionEnd: offset + expr.end,
      fullExpression: expr.full,
    });
  };

  /** A value with static text or several expressions: one binding, written as a template literal. */
  const pushTemplateLiteralBinding = (
    type: 'attr' | 'style',
    property: string,
    valueText: string,
    start: number,
    expressions: TemplateExpressionSpan[],
  ): void => {
    const signals = signalList([...new Set(expressions.flatMap((e) => extractSignalsFromExpression(e.expression)))]);
    if (signals.length === 0 && !options?.detectNonSignalBindings) return;
    bindings.push({
      element,
      type,
      signalName: signals[0] ?? '',
      signalNames: signals,
      jsExpression: valueLiteral(valueText, expressions),
      property,
      expressionStart: start,
      expressionEnd: start + valueText.length,
      fullExpression: valueText,
    });
  };

  // A ${…} alone in the tag: an element ref the component declares
  for (const value of element.tagValues ?? []) {
    // A when() there is reported once the parser has read the element to its end (whenInTagError)
    if (isWhenInTag(value.text)) continue;
    const name = /^\$\{\s*([A-Za-z_$][\w$]*)\s*\}$/.exec(value.text)?.[1];
    if (!name || !templateScope?.isRef(name)) {
      throw new TemplateError(
        ErrorCode.TAG_VALUE,
        `\`${snippet(value.text)}\` stands alone in the tag of \`<${element.tagName}>\`, where only an element ref goes.`,
        'For an attribute write `name=${…}`, and for a ref declare it in the component: `const input = ref()`.',
        value.text,
      );
    }
    bindings.push({
      element,
      type: 'ref',
      signalName: '',
      handlerExpression: name,
      expressionStart: value.start,
      expressionEnd: value.end,
      fullExpression: value.text,
    });
  }

  const bind = (attr: AttributeInfo): void => {
    const name = attr.name;
    if (name.startsWith('bind:')) {
      throw new TemplateError(
        ErrorCode.DIRECTIVE_ATTRIBUTE,
        `\`${snippet(name)}\` on \`<${element.tagName}>\` is not a two-way binding.`,
        name === 'bind:group'
          ? RADIO_FIX
          : name === 'bind:this'
            ? 'Declare `const box = ref()` in the component, and write it alone in the tag: `<div ${box}>`.'
            : 'Use `bind:value=${signal}` or `bind:checked=${signal}`, the two there are.',
        name,
      );
    }
    checkBoundInput(element, name);
    if (name.startsWith('class:') && !/^\$\{[\s\S]+\}$/.test(attr.value.trim())) {
      throw new TemplateError(
        ErrorCode.DIRECTIVE_ATTRIBUTE,
        `\`${snippet(name)}\` on \`<${element.tagName}>\` has no condition.`,
        `Write \`${snippet(name)}=\${condition}\`.`,
        name,
      );
    }
    if (name === 'class') checkOneClass(element, attr.value);
    const foreign = foreignName(name, element);
    if (foreign) throw foreign;
    // JSX's `onClick=${save}`, and HTML's own `onclick`: the browser runs the text of an attribute `on…` as a
    // script, so a value bound to one is code. A handler is bound with `@`.
    const handled = attr.value.includes('${') ? boundHandlerEvent(name, element.tagName) : undefined;
    if (handled) {
      throw new TemplateError(
        ErrorCode.FOREIGN_NAME,
        `\`${snippet(name)}=\${…}\` binds no handler: the browser runs the text of this attribute as a script.`,
        // React's `onChange` of a text field runs at each key, where the browser's `change` waits for the field to be left
        name === 'onChange' && isTextField(element)
          ? 'Write `bind:value=${signal}`, or `@input=${handler}`: `@change` runs when the field is left.'
          : `Write \`@${domEventMeant(handled) ?? handled}=\${handler}\`.`,
        name,
      );
    }
    if (name.startsWith('@')) {
      const eventParts = name.slice(1).split('.');
      const eventName = eventParts[0];
      const modifiers = eventParts.slice(1);
      if (!eventName) {
        throw new TemplateError(
          ErrorCode.EVENT_MODIFIER,
          `\`${snippet(name, 40)}\` names no event, so its handler is never called.`,
          `Write the event after it: \`@${['click', ...modifiers].join('.')}=\${handler}\`.`,
          name,
        );
      }
      checkModifiers(name, modifiers);
      const meant = domEventMeant(eventName);
      if (meant && !element.tagName.includes('-')) {
        throw new TemplateError(
          ErrorCode.EVENT_MODIFIER,
          `\`@${snippet(eventName, 40)}\` names no event of the browser, so its handler is never called.`,
          `Write \`@${[meant, ...modifiers].join('.')}\`.`,
          name,
        );
      }

      const eventExprMatch = attr.value.match(/^\$\{(.+)\}$/s);
      if (eventExprMatch && eventExprMatch[1]) {
        const handlerExpression = eventExprMatch[1].trim();
        bindings.push({
          element,
          type: 'event',
          signalName: '',
          eventName,
          eventModifiers: modifiers,
          handlerExpression,
          expressionStart: attr.start,
          expressionEnd: attr.end,
          fullExpression: `@${name.slice(1)}="${attr.value}"`,
        });
      } else {
        // Vue's `@click="save"`, and its `@submit.prevent` alone
        const written = /^\s*([A-Za-z_$][\w$.]*(?:\([^()]*\))?)\s*$/.exec(attr.value)?.[1];
        throw new TemplateError(
          ErrorCode.FOREIGN_NAME,
          `\`${snippet(name)}\` on \`<${snippet(element.tagName, 30)}>\` is given ${attr.value ? 'text' : 'nothing'}, and binds no handler.`,
          `Write \`${snippet(name)}=\${${snippet(written ?? 'handler', 40)}}\`.`,
          name,
        );
      }
      return;
    }

    // `style=${expr}` (the whole value is one expression) is an attribute binding written
    // through cssText; `style="prop: ${expr}"` binds each property individually, where each `${…}` is in a
    // property's value. One that gives declarations of its own, and a value with `!important`, which a
    // property of `style` does not take, are written through cssText as well.
    const wholeValueIsExpression =
      /^\s*\$\{[\s\S]*\}\s*$/.test(attr.value) && findTemplateExpressions(attr.value).length === 1;
    const styleExprs = name === 'style' && !wholeValueIsExpression ? findTemplateExpressions(attr.value) : [];
    const declarations = splitStyleDeclarations(attr.value, styleExprs).filter((d) => d.expressions.length > 0);
    const eachInItsProperty =
      declarations.reduce((count, d) => count + d.expressions.length, 0) === styleExprs.length &&
      !declarations.some((d) => /!\s*important\s*$/i.test(attr.value.slice(d.valueStart, d.valueEnd)));
    if (styleExprs.length > 0 && eachInItsProperty) {
      for (const declaration of declarations) {
        const expr = declaration.expressions[0]!;
        const valueIsOneExpression =
          declaration.expressions.length === 1 &&
          expr.start === declaration.valueStart &&
          expr.end === declaration.valueEnd;

        // `width: ${w()}px` or `margin: ${a()}px ${b()}em` — the static text belongs to the
        // value, so the whole declaration value is one binding written as a template literal.
        if (valueIsOneExpression) {
          pushExpressionBinding('style', declaration.property, expr, attr.valueStart);
        } else {
          pushTemplateLiteralBinding(
            'style',
            declaration.property,
            attr.value.substring(declaration.valueStart, declaration.valueEnd),
            attr.valueStart + declaration.valueStart,
            declaration.expressions,
          );
        }
      }
      return;
    }

    const attrExprs = findTemplateExpressions(attr.value);
    // Static text around an expression, or several expressions, make one binding whose value is
    // the whole attribute as a template literal: `class="btn ${kind()}"` writes `btn primary`.
    const staticText = attrExprs.reduce((rest, e) => rest.replace(e.full, ''), attr.value);
    if (attrExprs.length > 1 || (attrExprs.length === 1 && staticText.trim() !== '')) {
      pushTemplateLiteralBinding('attr', name, attr.value, attr.valueStart, attrExprs);
      return;
    }
    for (const expr of attrExprs) {
      pushExpressionBinding('attr', name, expr, attr.valueStart);
    }
  };
  const errors: TemplateError[] = [];
  for (const attr of attributesInOrder(element)) {
    try {
      bind(attr);
    } catch (error) {
      if (!(error instanceof TemplateError)) throw error;
      errors.push(error);
    }
  }
  return errors;
}
