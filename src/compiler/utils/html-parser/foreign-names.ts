/**
 * The names other frameworks write in a tag, which mean nothing in a template (THANE006).
 *
 * A template is HTML: a browser takes any name as an attribute of its own and says nothing, so a habit from React,
 * Vue, Angular, Svelte or Lit would build, and the page would lack what it was written for. Each is reported with
 * what a template has for it.
 */
import type { HtmlElement } from './types.js';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { isInsideSvg } from './html-utils.js';

/** JSX's names for attributes that HTML has another name for: every other name is the same however it is cased */
const JSX_NAMES: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
  defaultValue: 'value',
  defaultChecked: 'checked',
  httpEquiv: 'http-equiv',
  acceptCharset: 'accept-charset',
};

/** The SVG attributes with a `-` or a `:` in their names, which JSX writes in camel case */
const SVG_NAMES = new Map(
  (
    'alignment-baseline baseline-shift clip-path clip-rule color-interpolation color-interpolation-filters ' +
    'dominant-baseline fill-opacity fill-rule flood-color flood-opacity font-family font-size font-style ' +
    'font-weight image-rendering letter-spacing lighting-color marker-end marker-mid marker-start paint-order ' +
    'pointer-events shape-rendering stop-color stop-opacity stroke-dasharray stroke-dashoffset stroke-linecap ' +
    'stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor text-decoration text-rendering ' +
    'transform-origin vector-effect word-spacing writing-mode xlink:href'
  )
    .split(' ')
    .map((name) => [name.replace(/[-:](\w)/g, (_, letter: string) => letter.toUpperCase()), name]),
);

/** Properties of an element that hold what is in it, and are no attributes */
const CONTENT_NAMES = new Set(['innerHTML', 'outerHTML', 'dangerouslySetInnerHTML', 'textContent', 'innerText']);
const WRITE_CONTENT = 'Write the value in the content of the element: `<p>${value()}</p>`.';
const WRITE_MARKUP =
  'Write markup as a template. Markup that comes as text is set through a `ref()`, once it is safe: `box.el.innerHTML = clean`.';
const WRITE_WHEN = 'Write it around the element: `${when(open(), html`<p>Open</p>`)}`.';
const WRITE_REPEAT = "Write it around the element: `${repeat(items(), (item) => html`<li>…</li>`, { key: 'id' })}`.";
const WRITE_BIND = 'Write `bind:value=${signal}`, or `bind:checked=${signal}` for a checkbox.';

const attribute = (name: string): string =>
  name.startsWith('class.')
    ? `Write \`class:${snippet(name.slice(6), 30)}=\${condition}\`.`
    : name.startsWith('style.')
      ? `Write \`style="${snippet(name.slice(6).split('.')[0]!, 30)}: \${value()}"\`.`
      : `Write \`${snippet(name.replace(/^attr\./, ''), 40)}=\${…}\`.`;
const handler = (name: string): string => `Write \`@${snippet(name.split('.')[0]!, 40)}=\${handler}\`.`;

/** What to write for a directive's name without its prefix: Vue's and Angular's */
const DIRECTIVES: Record<string, string> = {
  'if': WRITE_WHEN,
  'else': WRITE_WHEN,
  'else-if': WRITE_WHEN,
  'show': WRITE_WHEN,
  'for': WRITE_REPEAT,
  'model': WRITE_BIND,
  'text': WRITE_CONTENT,
  'html': WRITE_MARKUP,
};

/** What a template has for a name that is another framework's by its form, or undefined for a name of HTML's */
const directiveFix = (name: string): string | undefined => {
  // Vue's `v-on:click` and `v-bind:src`, Svelte's `on:click`, and `x-…`, which Alpine has for the same
  const event = /^(?:[vx]-)?on:(.+)$/.exec(name)?.[1];
  if (event) return handler(event);
  const bound = /^[vx]-bind:(.+)$/.exec(name)?.[1];
  if (bound) return attribute(bound);
  const directive = /^[vx]-([a-z-]+)/.exec(name)?.[1];
  if (directive && Object.hasOwn(DIRECTIVES, directive)) return DIRECTIVES[directive];
  if (/^v-/.test(name)) return 'Take it out, and write what it did in the component.';
  // Svelte's `style:width`, and its transitions
  if (name.startsWith('style:')) return attribute(`style.${name.slice(6)}`);
  if (/^(?:transition|in|out|animate):/.test(name)) {
    return "Write a CSS `transition` or `animation` in the component's `styles`.";
  }
  // Angular's `*ngIf`, `[(ngModel)]`, `(click)` and `[src]`, and `#box`
  if (name.startsWith('*')) return /for/i.test(name) ? WRITE_REPEAT : WRITE_WHEN;
  if (name.startsWith('[(')) return WRITE_BIND;
  if (name.startsWith('(')) return handler(name.replace(/[()]/g, ''));
  if (name.startsWith('[')) return attribute(name.replace(/[[\]]/g, ''));
  if (name.startsWith('#') || name.startsWith('use:')) return refFix();
  if (name.startsWith('{')) return 'Write each attribute with its value: `title=${title()}`.';
  return undefined;
};

const refFix = (tag = 'div'): string =>
  `Declare \`const box = ref()\` in the component, and write it alone in the tag: \`<${snippet(tag, 20)} \${box}>\`.`;

const refused = (problem: string, fix: string, name: string): TemplateError =>
  new TemplateError(ErrorCode.FOREIGN_NAME, problem, fix, name);

/** The error for a name in a tag that is another framework's, or undefined for one that HTML or a template has */
export const foreignName = (name: string, element: HtmlElement): TemplateError | undefined => {
  const tag = snippet(element.tagName, 30);
  const own = `HTML reads it as an attribute of its own, \`${snippet(name.toLowerCase(), 40)}\`.`;
  const inHtml = Object.hasOwn(JSX_NAMES, name)
    ? JSX_NAMES[name]
    : isInsideSvg(element)
      ? SVG_NAMES.get(name)
      : undefined;
  if (inHtml) {
    return refused(
      `\`${name}\` on \`<${tag}>\` is the name JSX has for \`${inHtml}\`: ${own}`,
      `Write \`${inHtml}=…\`.`,
      name,
    );
  }
  // The prefixes other frameworks bind with: Vue's `:src`, Lit's `.value` and `?disabled`
  if (/^[:.?]/.test(name)) {
    return refused(
      `\`${snippet(name)}\` is not a binding: the \`${name[0]}\` prefix means nothing in a template.`,
      attribute(name.slice(1)),
      name,
    );
  }
  const fix = directiveFix(name);
  if (fix) {
    return refused(
      `\`${snippet(name)}\` on \`<${tag}>\` is no binding: it is how another framework writes one.`,
      fix,
      name,
    );
  }
  // An element of another library may have any of these for an attribute
  if (element.tagName.includes('-')) return undefined;
  if (CONTENT_NAMES.has(name)) {
    const text = name === 'textContent' || name === 'innerText';
    return refused(
      `\`${name}\` on \`<${tag}>\` is a property and no attribute, so nothing is shown.`,
      text ? WRITE_CONTENT : WRITE_MARKUP,
      name,
    );
  }
  if (name === 'classList') {
    return refused(
      `\`classList\` on \`<${tag}>\` is a property and no attribute, so no class is set.`,
      'Write `class:active=${condition}` for each class.',
      name,
    );
  }
  if (name === 'key') {
    return refused(
      `\`key\` on \`<${tag}>\` does nothing: a list tells its rows apart by the key that \`repeat()\` is given.`,
      "Give the list the name of the key: `repeat(items(), row, { key: 'id' })`.",
      name,
    );
  }
  if (name === 'ref') {
    return refused(`\`ref\` on \`<${tag}>\` does nothing: a template has no such attribute.`, refFix(tag), name);
  }
  return undefined;
};
