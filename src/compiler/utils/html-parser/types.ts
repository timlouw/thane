/**
 * HTML Parser — Type definitions
 */

import type { ParserBindingKind, ParserStateKind } from '../../../contracts/index.js';

export type ParserState = ParserStateKind;

export interface AttributeInfo {
  name: string;
  value: string;
  start: number;
  end: number;
  valueStart: number;
  valueEnd: number;
}

export interface TextNode {
  content: string;
  start: number;
  end: number;
}

/**
 * Base element with shared properties for all element types
 */
interface HtmlElementBase {
  tagName: string;
  tagStart: number;
  tagNameEnd: number;
  openTagEnd: number;
  closeTagStart: number;
  closeTagEnd: number;
  attributes: Map<string, AttributeInfo>;
  children: HtmlElement[];
  parent: HtmlElement | null;
  textContent: TextNode[];
  /** The `${…}`s alone in the tag (an element ref), as written, with their spans */
  tagValues?: { text: string; start: number; end: number }[] | undefined;
}

/**
 * A void or self-closing element (no closing tag)
 */
interface VoidElement extends HtmlElementBase {
  isSelfClosing: true;
  isVoid: boolean;
}

/**
 * A standard element with closing tag
 */
interface StandardElement extends HtmlElementBase {
  isSelfClosing: false;
  isVoid: false;
}

/**
 * A void element (br, img, etc.) that is not self-closing via />
 */
interface ImplicitVoidElement extends HtmlElementBase {
  isSelfClosing: false;
  isVoid: true;
}

export type HtmlElement = VoidElement | StandardElement | ImplicitVoidElement;

export interface BindingInfo {
  element: HtmlElement;
  type: ParserBindingKind;
  signalName: string;
  signalNames?: string[] | undefined;
  property?: string | undefined;
  expressionStart: number;
  expressionEnd: number;
  fullExpression: string;
  jsExpression?: string | undefined;
  thenTemplate?: string | undefined;
  elseTemplate?: string | undefined;
  itemsExpression?: string | undefined;
  itemVar?: string | undefined;
  indexVar?: string | undefined;
  itemTemplate?: string | undefined;
  /** A row that is a component call, `(item) => Card({ item })`: the component and its props as written */
  componentRow?: { componentName: string; propsExpression: string } | undefined;
  emptyTemplate?: string | undefined;
  trackByFn?: string | undefined;
  eventName?: string | undefined;
  eventModifiers?: string[] | undefined;
  handlerExpression?: string | undefined;
}

export interface ParseDiagnostic {
  message: string;
  position: number;
  severity: 'error' | 'warning';
}

export interface ParsedTemplate {
  roots: HtmlElement[];
  bindings: BindingInfo[];
  html: string;
  diagnostics: ParseDiagnostic[];
}

export const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

/**
 * The names the browser's parser knows as elements of HTML, the obsolete ones it still treats in a way of their
 * own among them (`image` becomes an `img`), and the roots of svg and MathML. A component's host element is never
 * one of them (hostTag).
 */
// prettier-ignore
export const HTML_ELEMENTS = new Set([
  'a', 'abbr', 'acronym', 'address', 'applet', 'area', 'article', 'aside', 'audio', 'b', 'base', 'basefont', 'bdi',
  'bdo', 'bgsound', 'big', 'blink', 'blockquote', 'body', 'br', 'button', 'canvas', 'caption', 'center', 'cite',
  'code', 'col', 'colgroup', 'data', 'datalist', 'dd', 'del', 'details', 'dfn', 'dialog', 'dir', 'div', 'dl', 'dt',
  'em', 'embed', 'fieldset', 'figcaption', 'figure', 'font', 'footer', 'form', 'frame', 'frameset', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup', 'hr', 'html', 'i', 'iframe', 'image', 'img', 'input', 'ins',
  'kbd', 'keygen', 'label', 'legend', 'li', 'link', 'listing', 'main', 'map', 'mark', 'marquee', 'math', 'menu',
  'menuitem', 'meta', 'meter', 'multicol', 'nav', 'nextid', 'nobr', 'noembed', 'noframes', 'noscript', 'object',
  'ol', 'optgroup', 'option', 'output', 'p', 'param', 'picture', 'plaintext', 'pre', 'progress', 'q', 'rb', 'rp',
  'rt', 'rtc', 'ruby', 's', 'samp', 'script', 'search', 'section', 'select', 'slot', 'small', 'source', 'spacer',
  'span', 'strike', 'strong', 'style', 'sub', 'summary', 'sup', 'svg', 'table', 'tbody', 'td', 'template',
  'textarea', 'tfoot', 'th', 'thead', 'time', 'title', 'tr', 'track', 'tt', 'u', 'ul', 'var', 'video', 'wbr', 'xmp',
]);

// Regex factories — fresh instances to avoid stale lastIndex bugs with /g.
// Match BARE signal calls: signalName() — NOT this.signalName()
/** `${when(` in content: a conditional with its templates */
export const WHEN_CONTENT_REGEX = () => /\$\{when\(/g;
export const REPEAT_REGEX = () => /\$\{repeat\(/g;
export const SIGNAL_EXPR_REGEX = () => /\$\{(\w+)\(\)\}/g;
