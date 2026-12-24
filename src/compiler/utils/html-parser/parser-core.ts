/**
 * HTML Parser — Core state-machine parser
 */

import type { ParserState, HtmlElement, BindingInfo, ParseDiagnostic, ParsedTemplate } from './types.js';
import { HTML_ELEMENTS, VOID_ELEMENTS } from './types.js';
import {
  findBindingsInText,
  findBindingsInAttributes,
  isEscaped,
  isWhenInTag,
  templateExpressionEnd,
  whenInTagError,
  type BindingDetectionOptions,
} from './binding-detection.js';
import { foreignName } from './foreign-names.js';
import { foreignContent, holdsHtml } from './html-utils.js';
import { BIND_PROPERTIES, PARSER_STATE } from '../../../contracts/index.js';
import { boundListenerKey, isBoundWrite } from '../template-markup.js';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';

/**
 * Whether an element is read as SVG or MathML, where `/>` ends an element: an `<svg>` or a `<math>`, what is
 * inside one and not in the HTML a `<foreignObject>` holds, and an element of neither HTML nor a component.
 */
const isForeign = (element: HtmlElement): boolean => {
  const own = element.tagName.toLowerCase();
  if (own === 'svg' || own === 'math' || foreignContent(element.parent)) return true;
  for (let up = element.parent; up; up = up.parent) if (holdsHtml(up.tagName)) return false;
  return !HTML_ELEMENTS.has(own) && !own.includes('-');
};

/** The start of `text` as its file has it on one line: what an error is located by */
const firstLine = (text: string): string => /^[^\r\n]{0,60}/.exec(text)![0];

/**
 * Mutable builder type used during parsing. All discriminant fields are writable.
 * Narrowed to the HtmlElement union when pushed into the tree.
 */
interface MutableHtmlElement {
  tagName: string;
  tagStart: number;
  tagNameEnd: number;
  openTagEnd: number;
  closeTagStart: number;
  closeTagEnd: number;
  attributes: Map<string, import('./types.js').AttributeInfo>;
  children: HtmlElement[];
  parent: HtmlElement | null;
  isSelfClosing: boolean;
  isVoid: boolean;
  textContent: import('./types.js').TextNode[];
  /** The `${…}`s alone in the tag (an element ref), as written, with their spans */
  tagValues?: { text: string; start: number; end: number }[] | undefined;
}

function createEmptyElement(tagName: string, tagStart: number, tagNameEnd: number): MutableHtmlElement {
  const isVoid = VOID_ELEMENTS.has(tagName.toLowerCase());
  return {
    tagName,
    tagStart,
    tagNameEnd,
    openTagEnd: 0,
    closeTagStart: 0,
    closeTagEnd: 0,
    attributes: new Map(),
    children: [],
    parent: null,
    isSelfClosing: false,
    isVoid,
    textContent: [],
  };
}

export function parseHtmlTemplate(html: string, options?: BindingDetectionOptions): ParsedTemplate {
  const roots: HtmlElement[] = [];
  const bindings: BindingInfo[] = [];
  const diagnostics: ParseDiagnostic[] = [];

  let state: ParserState = PARSER_STATE.TEXT;
  let pos = 0;

  let currentElement: MutableHtmlElement | null = null;
  let elementStack: HtmlElement[] = [];

  let tagName = '';
  let tagStart = 0;
  let attrName = '';
  let attrValue = '';
  let attrStart = 0;
  let attrValueStart = 0;
  let quoteChar = '';

  let textStart = 0;
  let textContent = '';

  let commentBuffer = '';
  let commentStart = 0;

  /** The first `${when(…)}` alone in a tag: reported once its element is read to its end */
  /** What is wrong with the attributes, found over the whole template and thrown together */
  const errors: TemplateError[] = [];
  let whenInTag: { element: HtmlElement; value: { text: string; start: number; end: number } } | undefined;

  const flushText = () => {
    if (textContent.trim()) {
      const parent = elementStack[elementStack.length - 1];
      if (parent) {
        parent.textContent.push({
          content: textContent,
          start: textStart,
          end: pos,
        });
        findBindingsInText(textContent, textStart, parent, bindings, options);
      } else {
        const virtualRoot: HtmlElement = {
          tagName: '__root__',
          tagStart: 0,
          tagNameEnd: 0,
          openTagEnd: 0,
          closeTagStart: 0,
          closeTagEnd: 0,
          attributes: new Map(),
          children: [],
          parent: options?.within ?? null,
          isSelfClosing: false,
          isVoid: false,
          textContent: [],
        };
        findBindingsInText(textContent, textStart, virtualRoot, bindings, options);
      }
    }
    textContent = '';
  };

  const pushElement = (mutable: MutableHtmlElement): HtmlElement => {
    const element = mutable as HtmlElement;
    const parent = elementStack[elementStack.length - 1];
    if (parent) {
      parent.children.push(element);
      element.parent = parent;
    } else {
      roots.push(element);
      element.parent = options?.within ?? null;
    }
    if (!element.isSelfClosing && !element.isVoid) {
      elementStack.push(element);
    }
    return element;
  };

  const closeElement = (closingTagName: string, closeStart: number, closeEnd: number) => {
    for (let i = elementStack.length - 1; i >= 0; i--) {
      const stackElement = elementStack[i];
      if (stackElement && stackElement.tagName.toLowerCase() === closingTagName.toLowerCase()) {
        // Report any implicitly closed (skipped) elements between the match and the stack top
        for (let j = elementStack.length - 1; j > i; j--) {
          const skipped = elementStack[j];
          if (skipped) {
            diagnostics.push({
              message: `Unclosed tag <${skipped.tagName}> (implicitly closed by </${closingTagName}>)`,
              position: skipped.tagStart,
              severity: 'warning',
            });
          }
        }
        stackElement.closeTagStart = closeStart;
        stackElement.closeTagEnd = closeEnd;
        elementStack.length = i;
        return;
      }
    }
    // No element of that name is open: a browser drops the tag, or makes an empty element of it (`</p>`,
    // `</br>`). Either way it is not what was written for, and `</>` is how JSX ends a fragment
    const name = snippet(closingTagName, 30);
    throw new TemplateError(
      ErrorCode.TEMPLATE_STRUCTURE,
      name
        ? `\`</${name}>\` ends no element: no \`<${name}>\` is open where it stands.`
        : '`</>` ends no element: a template has no `<>…</>` around its elements.',
      name
        ? `Remove it, or write the \`<${name}>\` it was meant to end.`
        : 'Write the elements side by side: a template takes several of them.',
      firstLine(html.slice(closeStart)),
    );
  };

  /**
   * Record the attribute. One written twice is an error: a browser keeps the first and drops the other, and so
   * would the binding in it be. The listener of a two-way binding is no attribute of the element's own, and has
   * a key of its own beside a handler written for the same event.
   */
  const setAttribute = (value: string, end: number, valueStart: number, valueEnd: number) => {
    const attributes = currentElement!.attributes;
    const key = attrName.startsWith('@') && isBoundWrite(value) ? boundListenerKey(attrName) : attrName;
    if (attributes.has(key)) {
      const tag = snippet(currentElement!.tagName, 30);
      const bound = (BIND_PROPERTIES as readonly string[]).includes(attrName);
      throw new TemplateError(
        ErrorCode.TEMPLATE_STRUCTURE,
        `\`${snippet(attrName, 30)}\` is written twice on \`<${tag}>\`: a browser keeps the first and drops the other.`,
        attrName.startsWith('@')
          ? `Write one \`${snippet(attrName, 30)}\`, with a handler that does both.`
          : bound
            ? `Write it once: \`bind:${attrName}=\${signal}\` is the \`${attrName}\` binding too.`
            : 'Write it once.',
        firstLine(html.slice(attrStart)),
      );
    }
    attributes.set(key, { name: attrName, value, start: attrStart, end, valueStart, valueEnd });
  };

  /** Close the open tag at `end` (just past its `>`), push the element and go back to text. */
  const finishOpenTag = (end: number, selfClosing: boolean) => {
    const element = currentElement!;
    if (selfClosing) element.isSelfClosing = true;
    element.openTagEnd = end;
    if (selfClosing || element.isVoid) {
      element.closeTagStart = end;
      element.closeTagEnd = end;
    }
    const pushed = pushElement(element);
    const tag = snippet(pushed.tagName, 30);
    // A name that starts with a capital is a component's, as JSX places one: HTML's own are written in lower case
    if (/^[A-Z]/.test(tag) && !(tag === tag.toUpperCase() && HTML_ELEMENTS.has(tag.toLowerCase()))) {
      throw new TemplateError(
        ErrorCode.TEMPLATE_STRUCTURE,
        `\`<${tag}>\` is written as an element: the browser makes an unknown \`<${tag.toLowerCase()}>\` of it, and no component is mounted.`,
        `Place the component with a call in the content: \`\${${tag}({ … })}\`, with its props in the object.`,
        firstLine(html.slice(pushed.tagStart)),
      );
    }
    // Web components, Vue and Svelte put what a parent passes in a `<slot>`: here it is a prop
    if (tag === 'slot') {
      throw new TemplateError(
        ErrorCode.TEMPLATE_STRUCTURE,
        '`<slot>` places nothing: a component has no shadow DOM, and the markup a parent passes is a prop.',
        'Declare a prop of the type `Fragment`, write `${props.body}` there, and pass it: `${Card({ body: html`<p>…</p>` })}`.',
        '<slot',
      );
    }
    // `/>` ends an element of HTML only where it has no content at all (`<br />`): on any other it is read as `>`
    if (selfClosing && !pushed.isVoid && !isForeign(pushed)) {
      throw new TemplateError(
        ErrorCode.TEMPLATE_STRUCTURE,
        `\`<${tag} />\` does not end the \`<${tag}>\`: in HTML \`/>\` is read as \`>\`, so what follows is put inside it.`,
        `Write \`<${tag}></${tag}>\`.`,
        firstLine(html.slice(pushed.tagStart)),
      );
    }
    errors.push(...findBindingsInAttributes(pushed, bindings, options));
    const when = pushed.tagValues?.find((value) => isWhenInTag(value.text));
    if (when && !whenInTag) whenInTag = { element: pushed, value: when };
    currentElement = null;
    state = PARSER_STATE.TEXT;
    textContent = '';
    textStart = end;
  };

  while (pos < html.length) {
    const char = html[pos]!;
    const nextChar = html[pos + 1];

    switch (state) {
      case PARSER_STATE.TEXT:
        if (char === '$' && nextChar === '{' && !isEscaped(html, pos)) {
          // An expression is text up to its closing brace, whatever it holds; unclosed, to the end
          const end = templateExpressionEnd(html, pos);
          if (textContent === '') textStart = pos;
          textContent += html.slice(pos, end === -1 ? html.length : end);
          pos = end === -1 ? html.length : end;
          continue;
        }

        if (char === '<') {
          flushText();
          if (nextChar === '!') {
            if (html.substring(pos, pos + 4) === '<!--') {
              state = PARSER_STATE.COMMENT;
              commentBuffer = '';
              commentStart = pos;
              pos += 4;
              continue;
            }
          }
          tagStart = pos;
          state = PARSER_STATE.TAG_OPEN;
        } else {
          if (textContent === '') {
            textStart = pos;
          }
          textContent += char;
        }
        break;

      case PARSER_STATE.TAG_OPEN:
        if (char === '/') {
          state = PARSER_STATE.TAG_CLOSE;
          tagName = '';
        } else if (/[a-zA-Z]/.test(char)) {
          state = PARSER_STATE.TAG_NAME;
          tagName = char;
        } else {
          state = PARSER_STATE.TEXT;
          textContent += '<' + char;
          textStart = tagStart;
        }
        break;

      case PARSER_STATE.TAG_NAME:
        if (/[\w\-:]/.test(char)) {
          tagName += char;
        } else if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
          state = PARSER_STATE.TAG_SPACE;
          currentElement = createEmptyElement(tagName, tagStart, pos);
        } else if (char === '>') {
          currentElement = createEmptyElement(tagName, tagStart, pos);
          finishOpenTag(pos + 1, false);
        } else if (char === '/' && nextChar === '>') {
          currentElement = createEmptyElement(tagName, tagStart, pos);
          finishOpenTag(pos + 2, true);
          pos++;
        } else {
          // A character that cannot continue a tag name, most likely after a missing space
          // (`<button@click=…>`). What follows is read as the attributes, for the mistakes in those: a `when()`
          // there has an error of its own, which says where it goes
          if (!html.startsWith('${when(', pos)) {
            errors.push(
              new TemplateError(
                ErrorCode.TEMPLATE_STRUCTURE,
                `\`<${snippet(tagName, 30)}\` has no space after it: \`${char}\` cannot be part of a tag name.`,
                `Write \`<${snippet(tagName, 30)} ${char}…\`.`,
                firstLine(html.slice(tagStart)),
              ),
            );
          }
          currentElement = createEmptyElement(tagName, tagStart, pos);
          state = PARSER_STATE.TAG_SPACE;
          continue;
        }
        break;

      case PARSER_STATE.TAG_SPACE:
        if (char === '>') {
          finishOpenTag(pos + 1, false);
        } else if (char === '/' && nextChar === '>') {
          finishOpenTag(pos + 2, true);
          pos++;
        } else if (char === '$' && nextChar === '{') {
          const valueEnd = templateExpressionEnd(html, pos);
          if (valueEnd !== -1) {
            (currentElement!.tagValues ??= []).push({ text: html.substring(pos, valueEnd), start: pos, end: valueEnd });
            pos = valueEnd - 1;
          }
        } else if (/[([*#{]/.test(char) && html[pos - 1] !== '$') {
          // No attribute of HTML starts with one of these: Angular's `(click)`, `[src]`, `*ngIf` and `#box`, JSX's `{...props}`
          const name = /^[^\s=>]+/.exec(html.slice(pos))![0];
          throw foreignName(name, currentElement as HtmlElement)!;
        } else if (/[a-zA-Z_:@.?]/.test(char)) {
          // `.` and `?` start no attribute of HTML: a name that begins with one is reported (THANE006)
          state = PARSER_STATE.ATTR_NAME;
          attrName = char;
          attrStart = pos;
        }
        break;

      case PARSER_STATE.ATTR_NAME:
        if (/[\w\-:@.]/.test(char)) {
          attrName += char;
        } else if (char === '=') {
          state = PARSER_STATE.ATTR_EQ;
        } else if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
          let lookAhead = pos + 1;
          while (lookAhead < html.length && /\s/.test(html[lookAhead]!)) {
            lookAhead++;
          }
          if (lookAhead < html.length && html[lookAhead] === '=') {
            pos = lookAhead - 1;
            state = PARSER_STATE.ATTR_NAME;
          } else {
            setAttribute('', pos, pos, pos);
            state = PARSER_STATE.TAG_SPACE;
          }
        } else if (char === '>') {
          setAttribute('', pos, pos, pos);
          finishOpenTag(pos + 1, false);
        }
        break;

      case PARSER_STATE.ATTR_EQ:
        if (char === '"' || char === "'") {
          quoteChar = char;
          attrValue = '';
          attrValueStart = pos + 1;
          state = PARSER_STATE.ATTR_VALUE_Q;
        } else if (char === '$' && nextChar === '{') {
          const valueEnd = templateExpressionEnd(html, pos);
          if (valueEnd !== -1) {
            setAttribute(html.substring(pos, valueEnd), valueEnd, pos, valueEnd);
            pos = valueEnd - 1;
            state = PARSER_STATE.TAG_SPACE;
          }
        } else if (char !== ' ' && char !== '\t' && char !== '\n' && char !== '\r') {
          attrValue = char;
          attrValueStart = pos;
          state = PARSER_STATE.ATTR_VALUE_UQ;
        }
        break;

      case PARSER_STATE.ATTR_VALUE_Q:
      case PARSER_STATE.ATTR_VALUE_UQ:
        if (char === '$' && nextChar === '{' && !isEscaped(html, pos)) {
          // An expression is part of the value up to its closing brace, whatever quotes it holds:
          // `class="${on() ? "a" : "b"}"` is one value
          const end = templateExpressionEnd(html, pos);
          attrValue += html.slice(pos, end === -1 ? html.length : end);
          pos = end === -1 ? html.length : end;
          continue;
        }
        if (state === PARSER_STATE.ATTR_VALUE_Q) {
          if (char === quoteChar) {
            setAttribute(attrValue, pos + 1, attrValueStart, pos);
            state = PARSER_STATE.TAG_SPACE;
          } else {
            attrValue += char;
          }
          break;
        }
        if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
          setAttribute(attrValue, pos, attrValueStart, pos);
          state = PARSER_STATE.TAG_SPACE;
        } else if (char === '>') {
          setAttribute(attrValue, pos, attrValueStart, pos);
          finishOpenTag(pos + 1, false);
        } else {
          attrValue += char;
        }
        break;

      case PARSER_STATE.TAG_CLOSE:
        if (/[\w\-:]/.test(char)) {
          tagName += char;
        } else if (char === '>') {
          flushText();
          closeElement(tagName, tagStart, pos + 1);
          state = PARSER_STATE.TEXT;
          textContent = '';
          textStart = pos + 1;
        }
        break;

      case PARSER_STATE.COMMENT:
        commentBuffer += char;
        if (commentBuffer.endsWith('-->')) {
          state = PARSER_STATE.TEXT;
          textContent = '';
          textStart = pos + 1;
        }
        break;

      default: {
        const exhaustive: never = state;
        throw new Error(`Unhandled parser state: ${String(exhaustive)}`);
      }
    }

    pos++;
  }

  // The template ends inside a tag, a quoted value or a comment: a browser drops what is left unfinished, and
  // the bindings in it were never found
  if (state === PARSER_STATE.ATTR_VALUE_Q) {
    throw new TemplateError(
      ErrorCode.TEMPLATE_STRUCTURE,
      `The value of \`${snippet(attrName, 30)}\` on \`<${snippet(tagName, 30)}>\` opens with a quote that is never closed, so the rest of the template is read as the value.`,
      `Close the value where it ends: \`${snippet(attrName, 30)}=${quoteChar}…${quoteChar}\`.`,
      firstLine(html.slice(attrStart)),
    );
  }
  if (state === PARSER_STATE.COMMENT) {
    throw new TemplateError(
      ErrorCode.TEMPLATE_STRUCTURE,
      `The comment \`${snippet(html.slice(commentStart), 40)}\` is never closed, so the rest of the template is inside it.`,
      'End the comment with `-->`.',
      firstLine(html.slice(commentStart)),
    );
  }
  if (state !== PARSER_STATE.TEXT && state !== PARSER_STATE.TAG_OPEN) {
    throw new TemplateError(
      ErrorCode.TEMPLATE_STRUCTURE,
      `The tag \`${snippet(html.slice(tagStart), 40)}\` is never closed: the template ends inside it.`,
      'End the tag with `>`.',
      firstLine(html.slice(tagStart)),
    );
  }

  flushText();

  // A conditional goes in content, around its element: the error holds the line to write for this element
  if (errors.length > 0) throw TemplateError.together(errors);
  if (whenInTag) throw whenInTagError(whenInTag.element, whenInTag.value, html);

  // Report any tags still open at end of input
  for (let i = elementStack.length - 1; i >= 0; i--) {
    const unclosed = elementStack[i];
    if (unclosed) {
      diagnostics.push({
        message: `Unclosed tag <${unclosed.tagName}> (reached end of template)`,
        position: unclosed.tagStart,
        severity: 'error',
      });
    }
  }

  return { roots, bindings, html, diagnostics };
}
