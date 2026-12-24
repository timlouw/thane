/**
 * JavaScript's own control flow of templates is not a form a template takes: a conditional is `when()` and a
 * list is `repeat()`. Each is a build error (THANE404) whose fix is the directive to write, built here from the
 * expression as it is written:
 *
 *   ${open() ? html`<p>Open</p>` : html`<p>Closed</p>`}   →  ${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}
 *   ${open() && html`<p>Open</p>`}                        →  ${when(open(), html`<p>Open</p>`)}
 *   ${a() ? x : b() ? y : z}                              →  ${when(a(), x, when(b(), y, z))}
 *   ${items().map((item) => html`<li>${item}</li>`)}      →  ${repeat(items(), (item) => html`<li>${item}</li>`)}
 *
 * A branch is a template: an html template, a fragment, a child component call, another such expression, or
 * nothing (`null`, `undefined`, `false`, `''`). A ternary or an `&&` without a template (text) is a value, and is
 * left as it is: a text binding. So is a `.map()` whose rows are text.
 *
 * And `when()`'s narrowing form, whose then-branch is a function of the condition's value, is read as the
 * branch it means:
 *
 *   ${when(user(), (u) => html`<p>${u.name}</p>`)}        →  ${when(user(), html`<p>${user().name}</p>`)}
 *
 * The branch reads the value again wherever it reads the parameter, so each of its bindings follows the
 * condition's signals.
 *
 * And the form `when()` has for an async computed, which is given itself, is read as the conditionals it means,
 * each between anchors of its own (`asyncWhen` reads it, the template inliner writes them). Its function receives
 * the value too, which here is what the computed has loaded:
 *
 *   ${when(user, (u) => html`<h1>${u.name}</h1>`, { loading: html`<p>Loading…</p>`, failed: html`<p>Failed</p>` })}
 *   →  ${when(user.error() === undefined && user.loading() && !user._l, html`<p>Loading…</p>`)}
 *      ${when((user.error() === undefined || user._l > 1) && (!user.loading() || user._l), html`<h1>${user().name}</h1>`)}
 *      ${when(user.error() !== undefined && !(user._l > 1), html`<p>Failed</p>`)}
 *
 * `_l` is what the runtime sets on an async computed once a run has given a value (ASYNC_LOADED): whether it has
 * loaded comes from the run, not from the value, so a loaded `null`, `0` or `''` is shown, and stays on screen
 * through every reload. It is above 1 (ASYNC_KEPT) while that value answers what the computed asks: reading the
 * same thing again and failing leaves it on screen, and `failed` is for a value that could not be shown at all,
 * or for one that was asked for after a signal changed. In a branch of a condition on the computed's `loading()`
 * (`when(user.loading(), A, when(user, ready, { failed }))`, loading on every run) nothing of it was on screen
 * through the run, and the conditions are the plain ones: `ready` without a failure, `failed` with one
 * (underOwnLoading). An option that is left out is a conditional that is not written.
 */
import * as ts from 'typescript/ast';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { findTemplateExpressions } from '../../utils/html-parser/index.js';
import { applyEdits, isHtmlTemplate, replaceReferences, type SourceEdit } from '../../utils/index.js';
import { closestName } from '../../utils/closest-name.js';
import { FN } from '../../utils/constants.js';
import { MarkupReader } from '../../utils/template-markup.js';
import { WHEN_STATES } from '../../../contracts/index.js';
import { rawText } from '../../utils/ast-utils.js';

/** What tells a template from a value, which the template inliner knows */
export interface BranchKinds {
  /** Whether a name stands for a template where one goes (a fragment) */
  isFragment(node: ts.Identifier): boolean;
  /** Whether a call is a child component call */
  isComponent(node: ts.CallExpression): boolean;
  /** Whether an expression reads a prop of the component typed Fragment (`props.body`) */
  isSlot(node: ts.Expression): boolean;
}

const unwrap = (node: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
};

/** `null`, `undefined`, `false` or an empty string: a branch that shows nothing */
const isNothing = (node: ts.Expression): boolean =>
  node.kind === ts.SyntaxKind.NullKeyword ||
  node.kind === ts.SyntaxKind.FalseKeyword ||
  (ts.isIdentifier(node) && node.text === 'undefined') ||
  ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text === '');

const isHtml = (node: ts.Expression): node is ts.TaggedTemplateExpression =>
  ts.isTaggedTemplateExpression(node) && isHtmlTemplate(node);

/** A call of `when()`, which goes where a template goes */
const isWhen = (node: ts.Expression): node is ts.CallExpression =>
  ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === FN.WHEN;

/** A `.map()` whose callback's concise body is a template or a call, which may be a child's */
const mapCall = (node: ts.Expression): { items: ts.Expression; row: ts.ArrowFunction; body: ts.Expression } | null => {
  if (!ts.isCallExpression(node) || node.arguments.length !== 1) return null;
  const callee = node.expression;
  const row = node.arguments[0]!;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'map' || !ts.isArrowFunction(row)) return null;
  if (ts.isBlock(row.body)) return null;
  const body = unwrap(row.body);
  return isHtml(body) || ts.isCallExpression(body) ? { items: callee.expression, row, body } : null;
};

const isAnd = (node: ts.Expression): node is ts.BinaryExpression =>
  ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;

/** JavaScript control flow of templates: the form it has, and the directive call that is written instead */
export interface ControlFlow {
  form: 'ternary' | 'and' | 'map';
  /**
   * The call to write, without `${` and `}`. With `width`, each template in it is cut to that many characters,
   * for a message.
   */
  directive(width?: number): string;
}

/**
 * The directive a `${}` expression of content means, when it is JavaScript control flow of templates, or null:
 * a ternary with a template in a branch, `&&` before a template, or a `.map()` whose rows are templates or child
 * components. The call is built from the expression as it is written, so it is the text to put in its place: the
 * control flow in the templates it holds is rewritten with it.
 */
export const desugar = (expr: ts.Expression, sourceFile: ts.SourceFile, kinds: BranchKinds): ControlFlow | null => {
  /** A node as it is written, with the control flow in the content of each html template in it rewritten */
  const source = (node: ts.Node): string => {
    const start = node.getStart(sourceFile);
    const edits: SourceEdit[] = [];
    const inTemplate = (literal: ts.TemplateLiteral): void => {
      if (!ts.isTemplateExpression(literal)) return;
      const markup = new MarkupReader();
      markup.read(rawText(literal.head));
      for (const span of literal.templateSpans) {
        const { place } = markup;
        markup.read(rawText(span.literal));
        const inner = unwrap(span.expression);
        if (place !== 'content' || !formOf(inner)) visit(span.expression);
        else {
          edits.push({
            start: span.expression.getStart(sourceFile) - start,
            end: span.expression.getEnd() - start,
            replacement: build(inner),
          });
        }
      }
    };
    const visit = (child: ts.Node): void => {
      if (ts.isTaggedTemplateExpression(child) && isHtmlTemplate(child)) inTemplate(child.template);
      else child.forEachChild(visit);
    };
    if (ts.isTemplateLiteral(node)) inTemplate(node);
    else visit(node);
    return applyEdits(node.getText(sourceFile), edits);
  };

  /** The list a `.map()` makes, when its rows are templates or child components */
  const listOf = (n: ts.Expression): ReturnType<typeof mapCall> => {
    const list = mapCall(n);
    return list && (isHtml(list.body) || kinds.isComponent(list.body as ts.CallExpression)) ? list : null;
  };

  /** What a branch is */
  const kindOf = (raw: ts.Expression): 'nothing' | 'template' | 'text' => {
    const n = unwrap(raw);
    if (isNothing(n)) return 'nothing';
    if (isHtml(n)) return 'template';
    if (ts.isIdentifier(n)) return kinds.isFragment(n) ? 'template' : 'text';
    if (ts.isConditionalExpression(n) || isAnd(n) || listOf(n)) return formOf(n) ? 'template' : 'text';
    if (ts.isCallExpression(n)) return kinds.isComponent(n) ? 'template' : 'text';
    return kinds.isSlot(n) ? 'template' : 'text';
  };

  /** The form of control flow an expression is, or null for a value */
  const formOf = (n: ts.Expression): ControlFlow['form'] | null => {
    if (ts.isConditionalExpression(n)) {
      return [kindOf(n.whenTrue), kindOf(n.whenFalse)].includes('template') ? 'ternary' : null;
    }
    if (isAnd(n)) return kindOf(n.right) === 'template' ? 'and' : null;
    return listOf(n) ? 'map' : null;
  };

  /** An html template as it is written, its content cut to `width` characters for a message */
  const template = (n: ts.TaggedTemplateExpression, width?: number): string => {
    const written = source(n.template).slice(1, -1);
    return `html\`${width === undefined ? written : snippet(written, width)}\``;
  };

  /** A branch as a directive's template argument, or '' for nothing */
  const branch = (raw: ts.Expression, width?: number): string => {
    const n = unwrap(raw);
    switch (kindOf(n)) {
      case 'nothing':
        return '';
      case 'template':
        if (isHtml(n)) return template(n, width);
        // A conditional in a branch is the when() it means, written as the branch; a list needs a template around it
        if (formOf(n) === 'map') return `html\`\${${build(n, width)}}\``;
        return formOf(n) ? build(n, width) : source(n);
      case 'text':
        // A branch of text beside a template: the template that shows it
        return (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && /^[^<>&`$\\{}]*$/.test(n.text)
          ? `html\`${n.text}\``
          : `html\`\${${source(n)}}\``;
    }
  };

  const build = (n: ts.Expression, width?: number): string => {
    if (ts.isConditionalExpression(n)) {
      const condition = source(n.condition);
      const then = branch(n.whenTrue, width);
      const otherwise = branch(n.whenFalse, width);
      if (then === '') {
        return `${FN.WHEN}(${isSimple(n.condition) ? `!${condition}` : `!(${condition})`}, ${otherwise})`;
      }
      return otherwise === '' ? `${FN.WHEN}(${condition}, ${then})` : `${FN.WHEN}(${condition}, ${then}, ${otherwise})`;
    }
    if (isAnd(n)) return `${FN.WHEN}(${source(n.left)}, ${branch(n.right, width)})`;
    const list = listOf(n)!;
    const params = list.row.parameters.map(source).join(', ');
    // A row that is a child component call stays one: repeat() mounts the component for each item
    const row = isHtml(list.body) ? template(list.body, width) : source(list.body);
    return `${FN.REPEAT}(${source(list.items)}, (${params}) => ${row})`;
  };

  const node = unwrap(expr);
  const form = formOf(node);
  return form ? { form, directive: (width) => build(node, width) } : null;
};

/**
 * THANE404 for `${open() && 'Open'}` in content, text written after `&&`: while the condition is not truthy the
 * page shows the condition's own value, and that is the text `false` or `0`. Null for any other expression.
 */
const textAfterAnd = (expr: ts.Expression, sourceFile: ts.SourceFile): TemplateError | null => {
  const node = unwrap(expr);
  if (!isAnd(node)) return null;
  const right = unwrap(node.right);
  if (!ts.isStringLiteralLikeNode(right) && !ts.isTemplateExpression(right)) return null;
  const condition = node.left.getText(sourceFile);
  const text = right.getText(sourceFile);
  const fix = `\${${condition} ? ${text} : ''}`;
  return new TemplateError(
    ErrorCode.NO_NESTED_HTML_TAGS,
    `\`\${${snippet(expr.getText(sourceFile), 60)}}\` shows the left side of its \`&&\` while that is not truthy: the text \`false\`, or \`0\`.`,
    fix.length <= LINE_MAX
      ? `Write \`${fix}\`.`
      : "Write it as a ternary that gives '' otherwise: `${open() ? 'Open' : ''}`.",
    expr.getText(sourceFile),
  ).at(expr.getStart(sourceFile));
};

/** The longest line a fix sentence prints: `Write \`…\`.` around it stays within a sentence's length */
const LINE_MAX = 150;

/**
 * THANE404 for JavaScript control flow of templates in content, or null for any other expression. The fix is the
 * directive to write in its place: whole when it fits a sentence, with its templates cut short when it does not.
 */
export const controlFlowError = (
  expr: ts.Expression,
  sourceFile: ts.SourceFile,
  kinds: BranchKinds,
): TemplateError | null => {
  const flow = desugar(expr, sourceFile, kinds);
  if (!flow) return textAfterAnd(expr, sourceFile);
  const written = expr.getText(sourceFile);
  const line = [undefined, 48, 32, 20, 12]
    .map((width) => `\${${flow.directive(width).replace(/\s+/g, ' ')}}`)
    .find((text) => text.length <= LINE_MAX);
  const list = flow.form === 'map';
  return new TemplateError(
    ErrorCode.NO_NESTED_HTML_TAGS,
    flow.form === 'ternary'
      ? `\`${snippet(written)}\` picks a template with a ternary, and in a template a conditional is \`when()\`.`
      : flow.form === 'and'
        ? `\`${snippet(written)}\` shows a template with \`&&\`, and in a template a conditional is \`when()\`.`
        : `\`${snippet(written)}\` makes rows with \`.map()\`, and in a template a list is \`repeat()\`.`,
    line
      ? `Write \`${line}\`.`
      : list
        ? 'Write it with `repeat()`: `${repeat(items(), (item) => html`<li>${item.name}</li>`)}`.'
        : 'Write it with `when()`: `${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}`.',
    written,
  ).at(expr.getStart(sourceFile));
};
/** Whether `expr` can be repeated wherever it is read without parentheses: a name, a call, a member or an element of one */
const isSimple = (expr: ts.Expression): boolean => {
  const n = unwrap(expr);
  if (ts.isIdentifier(n)) return true;
  if (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) return isSimple(n.expression);
  if (ts.isCallExpression(n)) return isSimple(n.expression);
  return false;
};

/** Whether a branch function gives a `when()`, or a template that holds one `when()` and nothing else */
const holdsOneWhen = (fn: ts.ArrowFunction | ts.FunctionExpression): boolean => {
  if (!ts.isArrowFunction(fn) || ts.isBlock(fn.body)) return false;
  const body = unwrap(fn.body);
  if (isWhen(body)) return true;
  if (!isHtml(body) || !ts.isTemplateExpression(body.template)) return false;
  const { head, templateSpans } = body.template;
  const [span, ...others] = templateSpans;
  return (
    others.length === 0 &&
    isWhen(unwrap(span!.expression)) &&
    head.text.trim() === '' &&
    span!.literal.text.trim() === ''
  );
};

/** Whether a function's body is a call, such as a component's: `(user) => Card({ user })` */
const isCallBody = (fn: ts.ArrowFunction | ts.FunctionExpression): boolean =>
  !ts.isBlock(fn.body) && ts.isCallExpression(unwrap(fn.body));

/**
 * The narrowing form's then-branch, `(value) => html\`…\``: the parameter's name, the text that reads the value
 * again (the condition, in parentheses unless it is a name, a call or a member of one), and the body template.
 * Throws THANE014 for a function that does not take one named parameter, or whose body is not an html template or
 * a `when()`. `loaded` is for the function an async computed's `when()` takes, which receives what the computed has
 * loaded: the value it reads again is a read of the computed.
 */
export const narrowing = (
  call: ts.CallExpression,
  fn: ts.ArrowFunction | ts.FunctionExpression,
  sourceFile: ts.SourceFile,
  loaded = false,
): { param: string; value: string; body: ts.TaggedTemplateExpression | ts.CallExpression } => {
  const written = call.getText(sourceFile);
  const [param, ...rest] = fn.parameters;
  const fail = (what: string): never => {
    throw new TemplateError(
      ErrorCode.WHEN_ARGUMENTS,
      `The then-branch of \`${snippet(written)}\` is a function ${what}.`,
      // A function that takes nothing reads nothing of the value: the template is what was meant, or the
      // `when()` that is all the template holds
      param && isCallBody(fn)
        ? `Write what it calls in a template: \`(${snippet(param.getText(sourceFile), 16)}) => html\`\${${snippet(fn.body.getText(sourceFile), 40)}}\`\`.`
        : !param
          ? holdsOneWhen(fn)
            ? 'Write the `when()` itself as the branch, with no function and no template around it: `when(a(), when(b(), B, C))`.'
            : 'Write the template itself, `html`…``: a function is for a branch that reads the value, `(value) => html`…``.'
          : loaded
            ? 'Write it `(value) => html`…``: it receives what the async computed has loaded.'
            : "Write it `(value) => html`…``: it receives the condition's value while it is truthy.",
    ).at(call.getStart(sourceFile));
  };
  if (!param) return fail('that takes no parameter');
  if (rest.length > 0 || !ts.isIdentifier(param.name)) return fail('that does not take one named parameter');
  const body = ts.isArrowFunction(fn) && !ts.isBlock(fn.body) ? unwrap(fn.body) : undefined;
  if (!body || !(isHtml(body) || isWhen(body))) return fail('whose body is not an `html` template');
  const read = again(call.arguments[0]!, sourceFile);
  return { param: (param.name as ts.Identifier).text, value: loaded ? `${read}()` : read, body };
};

/** The text that reads an expression again: as written, in parentheses unless it is a name, a call or a member of one */
const again = (expr: ts.Expression, sourceFile: ts.SourceFile): string =>
  isSimple(expr) ? expr.getText(sourceFile) : `(${expr.getText(sourceFile)})`;

/** `when()`'s form for an async computed, as it is written */
export interface AsyncWhen {
  /** The text that reads the computed again */
  value: string;
  /** What shows once a value has loaded: a template, or a function of the value */
  ready: ts.Expression;
  /** The `loading` option's value, when it is given */
  loading?: ts.Expression;
  /** The `failed` option's value, when it is given */
  failed?: ts.Expression;
}

const STATES_FIX = 'Write `{ loading: html`…`, failed: html`…` }`: either can be left out, and shows nothing then.';

/**
 * `when(user, ready, { loading, failed })`, the form `when()` has for an async computed, or null for a conditional.
 * `async` says whether the first argument is an async computed, by its type or by how the file declares it;
 * undefined where neither says, and options written in the call then say it is one. A call without a template,
 * or with more than three arguments, is left to the parser, which reports it.
 *
 * Throws THANE014 for options given with a condition, for a third argument of an async computed that is not its
 * options written in the call, and for an option `when()` does not have.
 */
export const asyncWhen = (
  call: ts.CallExpression,
  sourceFile: ts.SourceFile,
  async: boolean | undefined,
): AsyncWhen | null => {
  const [computed, ready, third] = call.arguments;
  if (!computed || !ready || call.arguments.length > 3) return null;
  const literal = third && unwrap(third);
  const options = literal && ts.isObjectLiteralExpression(literal) ? literal : undefined;
  if (!async && !options) return null;

  const text = (node: ts.Node, max?: number): string => snippet(node.getText(sourceFile), max);
  const problem = (message: string, fix: string): TemplateError =>
    new TemplateError(ErrorCode.WHEN_ARGUMENTS, message, fix);
  const at = (node: ts.Node): number => node.getStart(sourceFile);
  if (async === false) {
    throw problem(
      `\`when()\` is given the options \`${text(third!, 44)}\` with \`${text(computed, 40)}\`, which is not an async computed.`,
      'Give it the async computed itself, `when(user, …)`, or a template as the else-branch: `when(c, html`…`, html`…`)`.',
    ).at(at(third!));
  }
  if (third && !options) {
    throw problem(
      `\`when()\`'s third argument, \`${text(third, 44)}\`, is not the options of the async computed \`${text(computed, 40)}\`.`,
      'Write them in the call, `{ loading: html`…`, failed: html`…` }`; a conditional on its value is `when(user(), …)`.',
    ).at(at(third));
  }

  const states: { loading?: ts.Expression; failed?: ts.Expression } = {};
  for (const property of options?.properties ?? []) {
    const name =
      (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
      ts.isIdentifier(property.name)
        ? property.name
        : undefined;
    if (!name) {
      throw problem(
        `\`${text(property, 40)}\` in \`when()\`'s options is not an option written out, and the compiler reads them in the call.`,
        STATES_FIX,
      ).at(at(property));
    }
    const state = WHEN_STATES.find((known) => known === name.text);
    if (!state) {
      const near = closestName(name.text, WHEN_STATES);
      throw problem(
        `\`when()\` has no option \`${text(name, 40)}\`: for an async computed it takes \`loading\` and \`failed\`.`,
        near ? `Write \`${near}\`.` : STATES_FIX,
      ).at(at(property));
    }
    states[state] = ts.isPropertyAssignment(property) ? property.initializer : name;
  }
  return { value: again(computed, sourceFile), ready, ...states };
};
/** A template's text with each read of `name` in its expressions replaced by `value` (nested templates included) */
export const substituteInTemplate = (template: string, name: string, value: string): string => {
  let out = '';
  let last = 0;
  for (const span of findTemplateExpressions(template)) {
    out += template.slice(last, span.start) + '${' + replaceReferences(span.expression, name, value) + '}';
    last = span.end;
  }
  return out + template.slice(last);
};
