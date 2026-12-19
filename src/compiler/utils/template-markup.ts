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

/** Whether `markup` (a template's text so far) ends inside an element's tag */
export const inTag = (markup: string): boolean => /<[a-zA-Z][\w-]*[^<>]*$/.test(markup);

/** Whether `markup`, which ends inside a tag, ends where an attribute's value goes: after `=`, or in quotes */
export const inAttributeValue = (markup: string): boolean => {
  const tag = /<[a-zA-Z][\w-]*[^<>]*$/.exec(markup)?.[0] ?? '';
  const quotes = (quote: string): number => tag.split(quote).length - 1;
  // After `=`, past other substitutions of the same value (`=${a}${b}`, each `_` in the markup)
  return /=\s*_*$/.test(tag) || quotes('"') % 2 === 1 || quotes("'") % 2 === 1;
};

/** Whether `markup` ends where a `${…}` stands alone in a tag: the place of an element ref */
export const aloneInTag = (markup: string): boolean => inTag(markup) && !inAttributeValue(markup);
