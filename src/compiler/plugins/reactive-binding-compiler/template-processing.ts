/**
 * A template as its code binds it: its bindings, events and directives, each with the id its place is marked by,
 * and its markup with those marks in it. A component's template and a branch of a `when()` are read here; a row of
 * a `repeat()`, which writes its item's values itself, in repeat-analysis.ts.
 */

import type { ConditionalBlock, Directives, FirstValues, RepeatBlock, TemplatePart, WhenElseBlock } from './types.js';
import { checkWritten, processList, type RowReferences, type ThroughRow } from './repeat-analysis.js';
import { applyEdits, type SourceEdit } from '../../utils/index.js';
import {
  attributeDomProperty,
  foreignContent,
  initialValueMarkup,
  parseHtmlTemplate,
  type HtmlElement,
  type ParsedTemplate,
  type BindingInfo as ParsedBindingInfo,
} from '../../utils/html-parser/index.js';
import { safeEvaluateCondition } from './conditions.js';
import {
  anchorMark,
  createBoundElements,
  isPreformatted,
  nextId,
  replaceBinding,
  reportParseDiagnostics,
  writtenAsProperties,
  type Ids,
} from './template-utils.js';
import { staticMarkup, whitespaceEdits } from '../../utils/template-text.js';
import { TemplateError } from '../../errors.js';

/** `domProperty` for an attribute binding when a cheaper DOM property write applies (see attributeDomProperty). */
export const domPropertyFor = (binding: ParsedBindingInfo): { domProperty?: string | undefined } => {
  const domProperty =
    binding.type === 'attr' && binding.property ? attributeDomProperty(binding.property, binding.element) : undefined;
  return domProperty ? { domProperty } : {};
};

/**
 * The signals a directive follows: the ones its expression names, and where a row rewrote it (`through`), the row's
 * in place of its item (`item`)
 */
export const signalsFollowed = (
  { signalNames, signalName }: ParsedBindingInfo,
  through?: ThroughRow,
  item?: string,
): string[] => [
  ...new Set([
    ...(signalNames ?? [signalName]).filter((name) => name !== '' && name !== item),
    ...(through?.signals ?? []),
  ]),
];

/**
 * The directives of a template, each with its own templates processed, and the edits that put its anchors in its
 * place. The branch that is known to show first is written between them, and the runtime chooses where the
 * compiler cannot tell. `row` is given in the row of a list: a directive reads the row through its signals.
 */
export const processDirectives = (
  parsed: ParsedTemplate,
  values: FirstValues,
  ids: Ids,
  row?: RowReferences,
): Directives & { edits: SourceEdit[] } => {
  const conditionals: ConditionalBlock[] = [];
  const whenElse: WhenElseBlock[] = [];
  const repeats: RepeatBlock[] = [];
  const edits: SourceEdit[] = [];
  const all = parsed.bindings.filter(({ type }) => type === 'whenElse' || type === 'repeat');
  // The parser also finds the lists in the templates of another directive, and those are that directive's
  const own = all.filter(
    (inner) =>
      !all.some((outer) => outer.expressionStart < inner.expressionStart && inner.expressionEnd < outer.expressionEnd),
  );
  const branch = (id: string, template: string, element: HtmlElement): TemplatePart =>
    processPart(id, row ? row.template(template) : template, values, ids, element);

  for (const binding of own) {
    if (binding.type !== 'whenElse') continue;
    const through = row?.expression(binding.jsExpression!);
    const jsExpression = through?.expression ?? binding.jsExpression!;
    const signalNames = signalsFollowed(binding, through, row?.itemVar);
    const initialValue = safeEvaluateCondition(jsExpression, signalNames, values);
    const thenId = nextId(ids);
    // An else-branch that is left out, or empty, shows nothing
    const elseId = binding.elseTemplate!.trim() === '' ? undefined : nextId(ids);
    const then = branch(thenId, binding.thenTemplate!, binding.element);
    const condition = { signalNames, jsExpression, initialValue, then, foreign: foreignContent(binding.element) };
    let content = initialValue === true ? then.template : '';
    if (elseId === undefined) conditionals.push(condition);
    else {
      const otherwise = branch(elseId, binding.elseTemplate!, binding.element);
      whenElse.push({ ...condition, else: otherwise });
      content += anchorMark(thenId, '|') + (initialValue === false ? otherwise.template : '');
    }
    edits.push(replaceBinding(binding, anchorMark(thenId, '(') + content + anchorMark(thenId, ')')));
  }
  for (const binding of own) {
    if (binding.type !== 'repeat') continue;
    const list = processList(binding, parsed.html, values, ids, row);
    repeats.push(list);
    // A list's rows go before its anchor comment
    edits.push(replaceBinding(binding, anchorMark(list.id, '.')));
  }
  return { conditionals, whenElse, repeats, edits };
};

/** A component's template (`id` ''), or the branch `id` of a `when()`, which stands in the content of `within` */
const processPart = (
  id: string,
  template: string,
  values: FirstValues,
  ids: Ids,
  within: HtmlElement | undefined,
): TemplatePart => {
  const parsed = parseHtmlTemplate(template, { detectNonSignalBindings: true, within });
  reportParseDiagnostics(parsed);
  const { edits, ...directives } = processDirectives(parsed, values, ids);
  const bindings: TemplatePart['bindings'] = [];
  const events: TemplatePart['events'] = [];
  const elements = createBoundElements();
  const isEvent = ({ type }: ParsedBindingInfo): boolean => type === 'event' || type === 'ref';
  const own = parsed.bindings.filter(({ type }) => type !== 'whenElse' && type !== 'repeat');
  // The ids of a component's template go to its events after all its other bindings
  for (const binding of id ? own : [...own.filter((b) => !isEvent(b)), ...own.filter(isEvent)]) {
    const { type, element, property, jsExpression, signalName } = binding;
    // An event attribute's listener, or an element ref (`<input ${input}>`), which assigns the element to the ref
    if (type === 'event' || type === 'ref') {
      events.push({
        elementId: elements.idOf(element, () => nextId(ids)),
        eventName: binding.eventName ?? '',
        modifiers: binding.eventModifiers ?? [],
        handlerExpression: binding.handlerExpression!,
        ...(type === 'ref' ? { ref: true } : {}),
      });
      edits.push(replaceBinding(binding, ''));
      continue;
    }
    if (type !== 'text' && type !== 'style' && type !== 'attr') continue;

    // A signal alone (`${count()}`) has its first value in the markup, an expression (`${count() + 1}`) none
    const reads =
      jsExpression === undefined
        ? { signalName }
        : { signalNames: binding.signalNames ?? [], expression: jsExpression };
    const first = jsExpression === undefined ? values.get(signalName) : undefined;
    const markup = (first !== undefined && initialValueMarkup(first, type !== 'text')) || '';
    if (type === 'text') {
      const marker = nextId(ids);
      bindings.push({ id: marker, type, ...reads });
      // The marker, the text, and a comment that ends it: static text after it would otherwise be one with it. The
      // binding writes a text node, so there is always one, of a space where there is no text
      edits.push(replaceBinding(binding, `<!--${marker}-->${markup || ' '}<!---->`));
      continue;
    }
    bindings.push({
      id: elements.idOf(element, () => nextId(ids)),
      type,
      ...reads,
      ...(property ? { property } : {}),
      ...domPropertyFor(binding),
    });
    // A value without quotes gets them, or an empty one would take the next attribute as its value
    edits.push(replaceBinding(binding, template[binding.expressionStart - 1] === '=' ? `"${markup}"` : markup));
  }
  edits.push(...elements.marks());
  // A branch stands in a line of the template around it
  if (!isPreformatted(within)) edits.push(...whitespaceEdits(template, id ? 'layout' : 'trim'));
  return {
    id,
    template: staticMarkup(applyEdits(template, edits), writtenAsProperties(bindings)),
    bindings,
    events,
    ...directives,
  };
};

/**
 * The template of a component, of a fragment or of a slot, which stands in the content of `within`. A mistake in a
 * template inside a list's row is found in the row's rewritten text, so the source is read for it again: the error
 * quotes what the developer wrote, and is found where it stands.
 */
export const processTemplate = (
  template: string,
  values: FirstValues,
  ids: Ids,
  within?: HtmlElement,
): TemplatePart => {
  try {
    return processPart('', template, values, ids, within);
  } catch (error) {
    if (error instanceof TemplateError) checkWritten(template, within);
    throw error;
  }
};
