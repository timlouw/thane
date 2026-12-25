/** The templates that a component's code clones, in one list. */

import type { ForeignRoot } from '../../utils/html-parser/index.js';
import type { RepeatBlock, TemplatePart } from './types.js';

/** One of them: the component's own, a branch's of a `when()`, or the row's of a list */
export interface PlacedTemplate {
  of: TemplatePart | RepeatBlock;
  /** The lists whose rows it is in, the outermost first: for a row's template, its own list last */
  rows: readonly RepeatBlock[];
  /** It stands in an `<svg>` or a `<math>` */
  foreign: ForeignRoot | undefined;
}

export const isRow = (of: PlacedTemplate['of']): of is RepeatBlock => 'itemVar' in of;

/**
 * The template of `part`, and those of the directives in it at any depth, each before the ones inside it. At each
 * level the `when()`s without an else-branch come first, then those with one, then the lists. The two branches of a
 * `when()` are one level: the first kind in both, then the others in both.
 */
export const templatesOf = (part: TemplatePart, foreign?: ForeignRoot): PlacedTemplate[] => {
  const all: PlacedTemplate[] = [{ of: part, rows: [], foreign }];
  const within = (rows: readonly RepeatBlock[], ...level: PlacedTemplate['of'][]): void => {
    for (const { conditionals } of level)
      for (const { then, foreign } of conditionals) {
        all.push({ of: then, rows, foreign });
        within(rows, then);
      }
    for (const { whenElse } of level)
      for (const { then, else: otherwise, foreign } of whenElse) {
        all.push({ of: then, rows, foreign }, { of: otherwise, rows, foreign });
        within(rows, then, otherwise);
      }
    for (const { repeats } of level)
      for (const list of repeats) {
        const inner = [...rows, list];
        all.push({ of: list, rows: inner, foreign: list.foreign });
        within(inner, list);
      }
  };
  within([], part);
  return all;
};
