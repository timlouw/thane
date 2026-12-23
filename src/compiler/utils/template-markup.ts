/**
 * Where a `${…}` stands in a template, read from the template's text up to it (its markup so far, with each
 * earlier substitution standing as one character, `_`): in content, as an attribute's value, or alone in a tag.
 */

import { BIND_PROPERTIES } from '../../contracts/index.js';

/**
 * `bind:value=` or `bind:checked="` at the end of a template's text, where a `${…}` follows: a two-way binding.
 * Its groups are the property and the quote the value opens with.
 */
export const BIND_ATTRIBUTE = new RegExp(`\\sbind:(${BIND_PROPERTIES.join('|')})=(["']?)$`);

/** The listener a two-way binding adds to its element: it writes the signal from the element's property */
export const boundWrite = (signal: string, property: string): string => `(_e) => ${signal}(_e.target.${property})`;

/**
 * The key an element's attributes hold a two-way binding's listener under. No attribute can be written with a
 * space in its name, so the element's own handler for the same event (`bind:value=${name} @input=${check}`) is
 * another attribute, and both run.
 */
export const boundListenerKey = (event: string): string => `${event} bind`;

/** Whether an event attribute's value is the listener of a two-way binding */
export const isBoundWrite = (value: string): boolean =>
  new RegExp(`^\\$\\{\\(_e\\) => [\\s\\S]+\\(_e\\.target\\.(${BIND_PROPERTIES.join('|')})\\)\\}$`).test(value);

/** Where a template's text stops: in content, in a tag, in an attribute's value, or in a comment */
export type MarkupPlace = 'content' | 'tag' | 'value' | 'comment';

/** Elements whose content is text up to their end tag: a `<` in it opens nothing */
const TEXT_ELEMENT = /^(?:textarea|title|script|style)$/;

/**
 * Reads the text of a template piece by piece, as the `${…}`s cut it, and knows where each `${…}` stands. It is
 * the one judge of that for the compiler, the type check and the rules: quotes, a `>` in an attribute's value and
 * comments are read as a browser reads them.
 */
export class MarkupReader {
  place: MarkupPlace = 'content';
  /** The element whose tag is open, or was the last one read, in lower case */
  tag = '';
  /** What closes the open value: a quote, or '' for an unquoted one */
  #quote = '';
  /** The open value has begun: a quote after this is part of an unquoted value */
  #begun = false;
  /** The element whose text is read, up to its end tag */
  #textOf = '';
  #comment = '';

  /** Reads the text up to the next `${…}`, and gives it without its comments */
  read(text: string): string {
    let out = '';
    let at = 0;
    // The `${…}` before this text was the unquoted value, or a part of it
    if (this.place === 'value') this.#begun = true;
    while (at < text.length) {
      const from = at;
      if (this.place === 'comment') {
        const end = text.indexOf('-->', at);
        at = end === -1 ? text.length : end + 3;
        this.#comment = end === -1 ? this.#comment + text.slice(from) : '';
        if (end !== -1) this.place = 'content';
        continue;
      }
      if (this.place === 'content') {
        const open = this.#textOf ? text.toLowerCase().indexOf(`</${this.#textOf}`, at) : text.indexOf('<', at);
        this.#textOf = open === -1 ? this.#textOf : '';
        at = open === -1 ? text.length : open + 1;
        out += text.slice(from, at);
        if (open === -1) continue;
        if (text.startsWith('!--', at)) {
          out = out.slice(0, -1);
          // `<!-->` is a whole comment
          this.#comment = '<!';
          at += 1;
          this.place = 'comment';
          continue;
        }
        const name = /^[a-zA-Z][^\s/>]*/.exec(text.slice(at))?.[0];
        if (!name) continue;
        this.tag = name.toLowerCase();
        this.place = 'tag';
        at += name.length;
        out += name;
        continue;
      }
      const char = text[at++]!;
      out += char;
      if (this.place === 'value' && this.#quote) {
        if (char === this.#quote) this.place = 'tag';
      } else if (char === '>') {
        this.place = 'content';
        if (TEXT_ELEMENT.test(this.tag) && text[at - 2] !== '/') this.#textOf = this.tag;
      } else if (this.place === 'tag') {
        if (char !== '=') continue;
        this.place = 'value';
        this.#quote = '';
        this.#begun = false;
      } else if (/\s/.test(char)) {
        if (this.#begun) this.place = 'tag';
      } else if (!this.#begun) {
        this.#begun = true;
        if (char === '"' || char === "'") this.#quote = char;
      }
    }
    return out;
  }

  /** Keeps a `${…}` that stands in a comment, as it is written, for the error of a comment that never ends */
  skip(value: string): void {
    this.#comment += value;
  }

  /** At the end of the template: a comment that is still open, which no browser would show the rest of */
  get unclosed(): string {
    return this.place === 'comment' ? this.#comment : '';
  }
}

/** A template's text without its comments */
export const withoutComments = (markup: string): string => {
  const reader = new MarkupReader();
  return reader.read(markup) + reader.unclosed;
};
