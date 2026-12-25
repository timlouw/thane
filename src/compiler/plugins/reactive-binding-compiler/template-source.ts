/**
 * A template as the rest of the compiler reads it: one text, with what it names from around it written into it.
 *
 * A `${name}` of an html`` const of the component or the module, and an html template written as a whole `${}`, are
 * written out in their place, at any depth, and so is a fragment named where a directive takes a template
 * (`when(open(), details, summary)`). A child component call and an imported fragment get their placeholder
 * (placeholderOf). when()'s narrowing form becomes the branch it means, its form for an async computed the
 * conditionals it means (asyncStates), and `bind:value` the property and the listener it means. JavaScript's control
 * flow of templates in content, a ternary of templates, `cond && html`…`` and `items.map((item) => html`…`)`, is a
 * build error that prints the directive to write (THANE404, see control-flow.ts).
 *
 * The text is taken as it is written (raw), like every directive's template that the parser cuts from it: the escape
 * sequences stay in place until the template is emitted.
 */

import * as ts from 'typescript/ast';
import {
  FN,
  applyEdits,
  isAsyncComputedCall,
  isFunctionCall,
  isHtmlTemplate,
  replaceReferences,
  underOwnLoading,
  type SourceEdit,
} from '../../utils/index.js';
import {
  isWrittenFunction,
  propertyName,
  rawText,
  shorthandName,
  unwrapParens,
  type WrittenFunction,
} from '../../utils/ast-utils.js';
import { declarationOf, valueOf } from '../../utils/scope.js';
import { BIND_ATTRIBUTE, MarkupReader, boundWrite, withoutComments } from '../../utils/template-markup.js';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { ASYNC_KEPT, ASYNC_LOADED } from '../../../contracts/index.js';
import { asyncWhen, controlFlowError, narrowing, substituteInTemplate, type BranchKinds } from './control-flow.js';
import { ROW_OF_DIRECTIVE_FIX } from './repeat-analysis.js';
import { templateIn, templateOf } from './setup.js';
import { anchorMark, nextId } from './template-utils.js';
import type { ChildMount, FileCompilation } from './types.js';

/** What a template is read with, and what is found in it */
export interface TemplateReader {
  file: FileCompilation;
  /**
   * The child components and imported fragments found, in the order of their placeholders. A fragment used twice
   * brings its children twice, each a child of its own
   */
  mounts: ChildMount[];
  /** The component's props typed Fragment, which its template can mount (`${props.body}`) */
  slotProps: ReadonlySet<string>;
  /** Compiles a template passed to a child as a prop into the value the child mounts (`{ t, b }`) */
  compileSlot: (template: ts.TaggedTemplateExpression) => string;
  /** The names of the fragments being written out: one that uses itself is left as it is written */
  path?: ReadonlySet<string>;
}

/**
 * The placeholder of a child component call (`Card({ … })`, to a component the file can call) or of an imported
 * fragment named (`Spinner`), recorded in the reader's mounts; null for anything else. An imported fragment
 * without `${}` is written out in its place instead.
 */
const placeholderOf = (node: ts.Expression, reader: TemplateReader): string | null => {
  const { file, mounts } = reader;
  const add = (child: Omit<ChildMount, 'anchorId' | 'index'>): string => {
    const anchorId = nextId(file.ids);
    mounts.push({ ...child, anchorId, index: file.mountCount++ });
    return anchorMark(anchorId, '.');
  };
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    const componentName = node.expression.text;
    const component = file.names.components.get(componentName);
    if (!component) return null;
    const [props] = node.arguments;
    const slots: number[] = [];
    const propsExpression = props ? withSlots(props, reader, slots) : '{}';
    return add({ componentName, selector: component.selector, propsExpression, slots });
  }
  const fragment = ts.isIdentifier(node) ? file.names.fragments.get(node.text) : undefined;
  // A prop of the component typed Fragment is one too: the template the parent passed, mounted here
  if (!fragment && !isSlotRead(node, reader)) return null;
  return (
    fragment?.staticText ?? add({ componentName: node.getText(), selector: '', propsExpression: '', fragment: true })
  );
};

/** `props.body`, where `body` is a prop of the component typed Fragment */
const isSlotRead = (node: ts.Expression, { slotProps }: TemplateReader): boolean =>
  ts.isPropertyAccessExpression(node) &&
  ts.isIdentifier(node.expression) &&
  node.expression.text === 'props' &&
  slotProps.has(node.name.text);

/**
 * A child call's props as the parent's code passes them: each html template that is a prop's value (written there, or
 * a const that is named), compiled into the value the child mounts, in the parent's scope. `slots` is given the places
 * of those props among the object's properties.
 */
const withSlots = (props: ts.Expression, { compileSlot }: TemplateReader, slots: number[]): string => {
  const edits: SourceEdit[] = [];
  for (const [index, property] of ts.isObjectLiteralExpression(props) ? props.properties.entries() : []) {
    const template = templateIn(property);
    if (!template) continue;
    slots.push(index);
    const [value, name] = ts.isPropertyAssignment(property)
      ? [property.initializer, '']
      : [property, `${propertyName(property)}: `];
    edits.push(within(props, value, name + compileSlot(template)));
  }
  return applyEdits(props.getText(), edits);
};

/** The edit of the text of `node` that writes `replacement` in the place of a node in it */
const within = (node: ts.Node, part: ts.Node, replacement: string): SourceEdit => {
  const start = node.getStart();
  return { start: part.getStart() - start, end: part.end - start, replacement };
};

/**
 * THANE403 for a value in content that is a template by its type and in no form the compiler reads: what a computed,
 * a function, an object or a variable gives. A template is compiled where it is written, and is nothing to show when
 * the code runs.
 */
const refuseTemplateValue = (expr: ts.Expression, { file }: TemplateReader): void => {
  const value = unwrapParens(expr);
  if (isFunctionCall(value, FN.WHEN) || isFunctionCall(value, FN.REPEAT)) return;
  if (!file.options.types?.isTemplate(file.filePath, value.getStart(), value.end)) return;
  file.errors.push(
    new TemplateError(
      ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES,
      `\`\${${snippet(value.getText(), 40)}}\` gives a template when the code runs, and a template is compiled where it is written: nothing would show.`,
      ts.isIdentifier(value)
        ? `Declare it as the template itself, \`const ${snippet(value.text, 24)} = html\`…\`\`, and choose between two in a template: \`\${when(open(), A, B)}\`.`
        : 'Choose in the template, `${when(open(), A, B)}`; a function that makes markup is a component: `${Card({ name: name() })}`.',
    ).at(value.getStart()),
  );
};

/** Whether a name is a function the file declares */
const isFunctionOfFile = (name: ts.Identifier): boolean => {
  const by = declarationOf(name)?.by;
  return (
    !!by &&
    (ts.isFunctionDeclaration(by) ||
      (ts.isVariableDeclaration(by) && !!by.initializer && isWrittenFunction(by.initializer)))
  );
};

/**
 * THANE007 for a row of a `repeat()` that is a call of something other than a component: a `when()`, another
 * `repeat()`, or a function of the file that gives a template. The list calls it as a component, which it is not.
 */
const refuseCalledRow = (call: ts.CallExpression, { file }: TemplateReader): void => {
  const row = call.arguments[1];
  if (!row || !ts.isArrowFunction(row) || ts.isBlock(row.body)) return;
  const body = unwrapParens(row.body);
  if (!ts.isCallExpression(body) || !ts.isIdentifier(body.expression)) return;
  const name = body.expression.text;
  if (file.names.components.has(name)) return;
  const directive = name === FN.WHEN || name === FN.REPEAT;
  if (!directive && !isFunctionOfFile(body.expression)) return;
  file.errors.push(
    new TemplateError(
      ErrorCode.REPEAT_ROW_ROOT,
      directive
        ? 'A `repeat()` row is only a directive, and a row is one element, which the list clones and keeps track of.'
        : `The row \`${snippet(body.getText(), 30)}\` is a call of a function, and a row is a template or a component.`,
      directive
        ? ROW_OF_DIRECTIVE_FIX
        : `Write the template there, or make \`${snippet(name, 24)}\` a component: \`const ${snippet(name[0]!.toUpperCase() + name.slice(1), 24)} = defineComponent(…)\`.`,
    ).at(body.getStart()),
  );
};

/** The text of an html template */
export const templateSource = ({ template }: ts.TaggedTemplateExpression, reader: TemplateReader): string => {
  if (!ts.isTemplateExpression(template)) return withoutComments(rawText(template));
  const { components, fragments } = reader.file.names;
  const kinds: BranchKinds = {
    isFragment: (name) => fragmentOf(name, reader) !== undefined || fragments.has(name.text),
    isComponent: (call) => ts.isIdentifier(call.expression) && components.has(call.expression.text),
    isSlot: (node) => isSlotRead(node, reader),
  };
  const markup = new MarkupReader();
  let content = markup.read(rawText(template.head));
  for (const { expression, literal } of template.templateSpans) {
    const { place, tag } = markup;
    // Commented-out markup is not in the page, and neither is what it holds
    if (place === 'comment') {
      markup.skip(`\${${expression.getText()}}`);
      content += markup.read(rawText(literal));
      continue;
    }
    const after = markup.read(rawText(literal));
    if (place === 'content') {
      const flow = controlFlowError(expression, kinds);
      if (flow) throw flow;
      const text = markupOf(expression, reader);
      if (text === null) refuseTemplateValue(expression, reader);
      content += (text ?? expressionSource(expression, reader)) + after;
      continue;
    }
    // bind:value=${name} / bind:checked=${on}: the property's binding, and the listener that writes the signal
    const bound = BIND_ATTRIBUTE.exec(content);
    if (bound) {
      const [written, property, quote] = bound as unknown as [string, 'value' | 'checked', string];
      const signal = expression.getText();
      const event = property === 'checked' || tag === 'select' ? 'change' : 'input';
      content =
        content.slice(0, content.length - written.length) +
        ` ${property}=\${${signal}()} @${event}=\${${boundWrite(signal, property)}}` +
        (quote && after.startsWith(quote) ? after.slice(1) : after);
      continue;
    }
    // In a tag nothing is markup: a template, a fragment or a component there stays the value it is written as,
    // which the type check refuses, and its markup is not written into the tag
    content += expressionSource(expression, reader) + after;
  }
  return content + markup.unclosed;
};

/** The fragment of the file that a name stands for */
const fragmentOf = (name: ts.Identifier, { path }: TemplateReader): ts.TaggedTemplateExpression | undefined =>
  path?.has(name.text) ? undefined : templateOf(name);

/**
 * The text of what is given where a template goes: an html template, a fragment, a child component, or a `when()`,
 * whose text is the `${}` that holds it. Null for anything else.
 */
const markupOf = (node: ts.Expression, reader: TemplateReader): string | null => {
  if (isHtmlTemplate(node)) return templateSource(node, reader);
  if (isFunctionCall(node, FN.WHEN)) return asyncStates(node, reader) ?? expressionSource(node, reader);
  const fragment = ts.isIdentifier(node) ? fragmentOf(node, reader) : undefined;
  return fragment
    ? templateSource(fragment, { ...reader, path: new Set([...(reader.path ?? []), node.getText()]) })
    : placeholderOf(node, reader);
};

/**
 * The same of what a `when()` takes. Throws THANE014 for a template that holds one `when()` and nothing else:
 * `when(a, A, html`${when(b, B, C)}`)`. The `when()` itself goes there, `when(a, A, when(b, B, C))`, which is the one
 * way to write a chain. A fragment that holds a `when()` is given by its name, and is left alone.
 */
const branchOf = (node: ts.Expression, reader: TemplateReader): string | null => {
  if (isHtmlTemplate(node) && ts.isTemplateExpression(node.template)) {
    const { head, templateSpans } = node.template;
    const [span, ...others] = templateSpans;
    if (
      others.length === 0 &&
      isFunctionCall(span!.expression, FN.WHEN) &&
      (head.text + span!.literal.text).trim() === ''
    ) {
      throw new TemplateError(
        ErrorCode.WHEN_ARGUMENTS,
        `\`${snippet(node.getText())}\` is a template that holds one \`when()\` and nothing else, where a \`when()\` takes a template.`,
        'Write the `when()` itself there, without the template around it: `when(a(), A, when(b(), B, C))`.',
      ).at(node.getStart());
    }
  }
  return markupOf(node, reader);
};

/**
 * The branch that the function a `when()` takes means, `(value) => html`…``: its template, which reads the value
 * again wherever the function reads its parameter, and so do the props of the children in it. `loaded` is for the
 * function an async computed's `when()` takes, whose value is what the computed has loaded.
 */
const narrowedBranch = (
  call: ts.CallExpression,
  fn: WrittenFunction,
  reader: TemplateReader,
  loaded = false,
): string => {
  const { param, value, body } = narrowing(call, fn, loaded);
  const before = reader.mounts.length;
  const text = substituteInTemplate(branchOf(body, reader)!, param, value);
  for (const mount of reader.mounts.slice(before)) {
    mount.propsExpression = replaceReferences(mount.propsExpression, param, value);
  }
  return text;
};

/**
 * Whether the first argument of a `when()` is an async computed, which the call then shows the state of. The
 * type check says so where it read the file: an `AsyncComputed` that may not be missing (one that may be is a
 * condition, `when(found, …)`). Without it, a name the component or the module declares as `computed(async …)`
 * is one, and of anything else nothing is known (undefined).
 */
const isAsyncComputed = (node: ts.Expression, { file }: TemplateReader): boolean | undefined => {
  const { types } = file.options;
  if (types?.has(file.filePath)) {
    const place = [file.filePath, node.getStart(), node.end] as const;
    return types.kindAt(...place) === 'async-computed' && !types.mayBeMissing(...place);
  }
  const name = unwrapParens(node);
  return (ts.isIdentifier(name) && isAsyncComputedCall(valueOf(name))) || undefined;
};

/**
 * `${when(user, ready, { loading, failed })}`, the form `when()` has for an async computed (control-flow.ts), as the
 * conditionals it means, each between anchors of its own; null for a `when()` of a condition. A function as `ready`
 * reads the computed's value wherever it reads its parameter. Throws THANE014 for what is not a template where one
 * goes.
 */
const asyncStates = (call: ts.CallExpression, reader: TemplateReader): string | null => {
  const [first] = call.arguments;
  const parts = first ? asyncWhen(call, isAsyncComputed(first, reader)) : null;
  if (!parts) return null;

  const given = (node: ts.Expression, what: string, fix: string): string => {
    const text = branchOf(node, reader);
    if (text !== null) return text;
    throw new TemplateError(
      ErrorCode.WHEN_ARGUMENTS,
      `\`when()\`'s ${what}, \`${snippet(node.getText())}\`, is not a template.`,
      fix,
    ).at(node.getStart());
  };
  const state = (name: 'loading' | 'failed'): string | undefined =>
    parts[name] &&
    given(
      parts[name],
      `\`${name}\` option`,
      `Make it an \`html\` template, a fragment or a component call: \`${name}: html\`<p>…</p>\`\`.`,
    );
  const show = (condition: string, text: string | undefined): string =>
    text === undefined ? '' : `\${${FN.WHEN}(${condition}, html\`${text}\`)}`;

  const { value, ready } = parts;
  // In the order they are written out, which is the order their children's placeholders are numbered in
  const loading = state('loading');
  const loaded = isWrittenFunction(ready)
    ? narrowedBranch(call, ready, reader, true)
    : given(
        ready,
        'second argument',
        'Make it an `html` template, a fragment, a component call, or a function `(value) => html`…`` of what it loaded.',
      );
  const failed = state('failed');
  const settled = `${value}.error() === undefined`;
  const isFirst = `${settled} && ${value}.loading() && !${value}.${ASYNC_LOADED}`;
  // In a branch of a condition on its `loading()`, nothing of it was on screen through the run: the value, or
  // the failure
  if (underOwnLoading(call)) {
    return (
      show(isFirst, loading) +
      show(`${settled} && (!${value}.loading() || ${value}.${ASYNC_LOADED})`, loaded) +
      show(`${value}.error() !== undefined`, failed)
    );
  }
  // The value that loaded still answers what the computed asks: a read of the same thing that fails keeps it
  const kept = `${value}.${ASYNC_LOADED} > ${ASYNC_KEPT}`;
  return (
    show(isFirst, loading) +
    show(`(${settled} || ${kept}) && (!${value}.loading() || ${value}.${ASYNC_LOADED})`, loaded) +
    show(`${value}.error() !== undefined && !(${kept})`, failed)
  );
};

/** Where a directive call takes a template: when()'s branches, and repeat()'s `empty` option, `empty: spinner` or `{ empty }` */
const templateArguments = (call: ts.Node): ts.Expression[] => {
  if (isFunctionCall(call, FN.WHEN)) return call.arguments.slice(1, 3);
  const options = isFunctionCall(call, FN.REPEAT) ? call.arguments[2] : undefined;
  return (options && ts.isObjectLiteralExpression(options) ? [...options.properties] : []).flatMap((property) => {
    if (propertyName(property) !== 'empty') return [];
    if (ts.isShorthandPropertyAssignment(property)) return [shorthandName(property)];
    return ts.isPropertyAssignment(property) ? [property.initializer] : [];
  });
};

/**
 * The `${}` that holds an expression, with what is given in it where a directive takes a template, and the html
 * templates written anywhere in it, as templates of their texts. A `when()` written as a branch of a `when()` becomes
 * the template that holds it: `when(a, A, when(b, B, C))` shows A, or else B, or else C.
 */
const expressionSource = (expression: ts.Expression, reader: TemplateReader): string => {
  const edits: SourceEdit[] = [];
  const given = new Set<ts.Node>();
  // Read in the order it is written, which is the order that what it mounts is numbered in
  const visit = (node: ts.Node): void => {
    if (given.has(node) || isHtmlTemplate(node)) {
      const text = textOf(node as ts.Expression);
      if (text !== null) {
        // A shorthand property keeps its name: `{ empty }` → `{ empty: html`…` }`
        const name = ts.isShorthandPropertyAssignment(node.parent) ? `${node.getText()}: ` : '';
        edits.push(within(expression, node, `${name}html\`${text}\``));
        return;
      }
    }
    if (ts.isCallExpression(node)) {
      if (isFunctionCall(node, FN.REPEAT)) refuseCalledRow(node, reader);
      for (const argument of templateArguments(node)) given.add(argument);
    }
    node.forEachChild(visit);
  };
  const textOf = (node: ts.Expression): string | null => {
    // when(value, (v) => html`…`, …): the branch reads the value again wherever it reads v
    const call = node.parent;
    if (!given.has(node) || !isFunctionCall(call, FN.WHEN)) return markupOf(node, reader);
    return isWrittenFunction(node) && node === call.arguments[1]
      ? narrowedBranch(call, node, reader)
      : branchOf(node, reader);
  };
  visit(expression);
  return `\${${applyEdits(expression.getText(), edits)}}`;
};
