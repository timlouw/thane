/**
 * Child component hosts in the template.
 *
 * The binding compiler writes a placeholder comment where a child component call was written, as it reads
 * the template (`${Card({…})}` → `<!--b3.-->`). The child's host element takes its place in the template
 * (`<x-card data-thane-ref="b3"></x-card>`), so the clone creates it and compiled code reaches it by
 * path and mounts the child into it. Compiled code used to create that element when it bound the
 * template (`createElement` and `replaceWith`); now the clone creates it, in the same place.
 *
 * Where the browser's parser would not keep an element in the placeholder's place (it moves one
 * out of a table, does not keep one inside a `<select>`), the comment stays as the child's anchor
 * and the host replaces it at mount, as before. A placeholder
 * can be in more than one template (a branch pre-rendered in its parent is in both); the host goes
 * in only when it fits in every one.
 */

import type { EmitOptions } from './types.js';
import type { ChildMountInfo } from './types.js';
import { buildDomModel, cookTemplateText, type DomModel, type DomNode } from './dom-model.js';
import { walkDirectives, type DirectiveRoots } from './directive-tree.js';
import { anchorMark, BOUND_MARK } from './template-utils.js';
import { HTML_ELEMENTS } from '../../utils/html-parser/types.js';
import { holdsHtml, type ForeignRoot } from '../../utils/html-parser/index.js';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';

/**
 * The element a child component is mounted in: one named by its selector, `<todo-item>`. A selector that is the
 * name of an element of HTML (a component declared as `Dialog`, `Link` or `Input`) gets a hyphen after it,
 * `<dialog->`: the browser's own element would hide the component (a closed dialog, a link), or never show what
 * is put inside it (an input), and say nothing. A name with a hyphen is never an element of HTML.
 */
export const hostTag = (selector: string): string => (HTML_ELEMENTS.has(selector) ? `${selector}-` : selector);

const modelOf = (html: string, foreign?: ForeignRoot): DomModel => buildDomModel(cookTemplateText(html), foreign);

/** A component that stands in an `<svg>` or a `<math>`: its element is one of HTML, which neither shows */
export const childInForeign = (name: string, foreign: ForeignRoot): TemplateError =>
  new TemplateError(
    ErrorCode.TEMPLATE_STRUCTURE,
    `\`${snippet(name, 40)}\` stands in ${foreign === 'svg' ? 'an `<svg>`' : 'a `<math>`'}, which does not show a component: its element is one of HTML.`,
    foreign === 'svg'
      ? 'Put it in a `<foreignObject>`, or write the shape as a fragment: `const shape = html`<g>…</g>``.'
      : 'Put it in an `<mtext>`, or write its markup as a fragment: `const part = html`<mrow>…</mrow>``.',
    name,
  );

const find = (model: DomModel, match: (n: DomNode) => boolean): DomNode | undefined => {
  const walk = (nodes: DomNode[]): DomNode | undefined => {
    for (const n of nodes) {
      if (match(n)) return n;
      const inner = walk(n.children);
      if (inner) return inner;
    }
    return undefined;
  };
  return walk(model.roots);
};

/** A node's position: its index among its siblings, at each level from the top. */
const positionOf = (model: DomModel, node: DomNode): string => {
  const at: number[] = [];
  for (let n: DomNode | null = node; n; n = n.parent)
    at.unshift((n.parent ? n.parent.children : model.roots).indexOf(n));
  return at.join('.');
};

/** The language of the content a node stands in (see foreignContent) */
const languageAt = (node: DomNode, foreign: ForeignRoot | undefined): ForeignRoot | undefined => {
  for (let p = node.parent; p; p = p.parent) {
    if (p.tag === 'svg' || p.tag === 'math') return p.tag;
    if (holdsHtml(p.tag)) return undefined;
  }
  return foreign;
};

/** True when the browser keeps `host`, as an HTML element, in the place of child `id`'s placeholder in `html`. */
const hostFits = (html: string, foreign: ForeignRoot | undefined, id: string, name: string, host: string): boolean => {
  const before = modelOf(html, foreign);
  const anchor = find(before, (n) => n.kind === 'comment' && n.data === `${id}.`);
  if (!anchor) return false;
  const language = languageAt(anchor, foreign);
  if (language) throw childInForeign(name, language);
  const after = modelOf(html.replace(anchorMark(id, '.'), host), foreign);
  const placed = find(after, (n) => n.kind === 'element' && n.attrs.get(BOUND_MARK) === id);
  // The host must be where the placeholder was: in the same parent. (Its index there can differ: the
  // production minifier drops whitespace between two elements, not between an element and a comment.)
  const parentOf = (model: DomModel, n: DomNode): string => (n.parent ? positionOf(model, n.parent) : 'top');
  return (
    placed !== undefined &&
    after.problems.length === before.problems.length &&
    parentOf(after, placed) === parentOf(before, anchor)
  );
};

/**
 * Put each child's host into the templates in place of its placeholder where it fits (see above),
 * changing the component template and the directive blocks' templates in place. Returns the ids of
 * the children whose host is in the template; the others keep their comment anchor.
 */
export const placeChildHosts = (
  mounts: readonly ChildMountInfo[],
  component: { template: string },
  directives: DirectiveRoots,
  emit: EmitOptions,
  foreign?: ForeignRoot,
): Set<string> => {
  const hosts = new Set<string>();
  // Every template of the component: its own, and each branch's and row's
  const slots: { get: () => string; set: (html: string) => void; foreign: ForeignRoot | undefined }[] = [
    { get: () => component.template, set: (html) => (component.template = html), foreign },
  ];
  walkDirectives(directives, {
    cond: (c) =>
      void slots.push({
        get: () => c.templateContent,
        set: (html) => (c.templateContent = html),
        foreign: c.foreign,
      }),
    whenElse: (we) =>
      void slots.push(
        { get: () => we.thenTemplate, set: (html) => (we.thenTemplate = html), foreign: we.foreign },
        { get: () => we.elseTemplate, set: (html) => (we.elseTemplate = html), foreign: we.foreign },
      ),
    repeat: (rep) => {
      if (rep.componentRow && rep.foreign) throw childInForeign(rep.componentRow.componentName, rep.foreign);
      slots.push({ get: () => rep.itemTemplate, set: (html) => (rep.itemTemplate = html), foreign: rep.foreign });
    },
  });
  for (const cm of mounts) {
    // A fragment is mounted before its placeholder
    if (cm.fragment) continue;
    const mark = anchorMark(cm.anchorId, '.');
    const tag = hostTag(emit.selector(cm.selector));
    const host = `<${tag} ${BOUND_MARK}="${cm.anchorId}"></${tag}>`;
    const holders = slots.filter((slot) => slot.get().includes(mark));
    if (
      holders.length === 0 ||
      !holders.every((slot) => hostFits(slot.get(), slot.foreign, cm.anchorId, cm.componentName, host))
    )
      continue;
    for (const slot of holders) slot.set(slot.get().replace(mark, host));
    hosts.add(cm.anchorId);
  }
  return hosts;
};
