/**
 * JavaScript's own control flow of templates is not a form a template takes: a conditional is `when()` and a
 * list is `repeat()`. Each is a build error (THANE404) whose fix is the directive to write, built here from the
 * expression as it is written:
 *
 *   ${open() ? html`<p>Open</p>` : html`<p>Closed</p>`}   →  ${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}
 *   ${open() && html`<p>Open</p>`}                        →  ${when(open(), html`<p>Open</p>`)}
 *   ${a() ? x : b() ? y : z}                              →  ${when(a(), x, html`${when(b(), y, z)}`)}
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
 */
import ts from 'typescript';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { findTemplateExpressions } from '../../utils/html-parser/index.js';
import { applyEdits, isHtmlTemplate, replaceReferences, type SourceEdit } from '../../utils/index.js';
import { FN } from '../../utils/constants.js';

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
      // The markup so far, each `${}` standing as one character: whether a span is in an element's tag
      let markup = literal.head.rawText ?? '';
      for (const span of literal.templateSpans) {
        const inTag = /<[A-Za-z][^<>]*$/.test(markup);
        markup += '_' + (span.literal.rawText ?? '');
        const inner = unwrap(span.expression);
        if (inTag || !formOf(inner)) visit(span.expression);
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
      else ts.forEachChild(child, visit);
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
        return formOf(n) ? `html\`\${${build(n, width)}}\`` : source(n);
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
  if (!flow) return null;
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

/**
 * The narrowing form's then-branch, `(value) => html\`…\``: the parameter's name, the text that reads the value
 * again (the condition, in parentheses unless it is a name, a call or a member of one), and the body template.
 * Throws THANE014 for a function that does not take one named parameter, or whose body is not an html template.
 */
export const narrowing = (
  call: ts.CallExpression,
  fn: ts.ArrowFunction | ts.FunctionExpression,
  sourceFile: ts.SourceFile,
): { param: string; value: string; body: ts.TaggedTemplateExpression } => {
  const written = call.getText(sourceFile);
  const fail = (what: string): never => {
    throw new TemplateError(
      ErrorCode.WHEN_ARGUMENTS,
      `The then-branch of \`${snippet(written)}\` is a function ${what}.`,
      "Write it `(value) => html`…``: it receives the condition's value without `null` and `undefined`.",
    ).at(call.getStart(sourceFile));
  };
  const [param, ...rest] = fn.parameters;
  if (!param || rest.length > 0 || !ts.isIdentifier(param.name)) return fail('that does not take one named parameter');
  const body = ts.isArrowFunction(fn) && !ts.isBlock(fn.body) ? unwrap(fn.body) : undefined;
  if (!body || !isHtml(body)) return fail('whose body is not an `html` template');
  const condition = call.arguments[0]!;
  const value = isSimple(condition) ? condition.getText(sourceFile) : `(${condition.getText(sourceFile)})`;
  return { param: (param.name as ts.Identifier).text, value, body };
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
