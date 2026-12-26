/**
 * The start tags that an `html` template writes, with where each attribute's value is in the source. Markup that a
 * `${…}` gives the template is a template of its own.
 */
import * as ts from 'typescript/ast';

/** How a `${…}` stands in an attribute's value */
export const HOLE = '\0';

export interface TagAttribute {
  /** In lower case, as the parser reads it: `href`, `class`, `class:active`, `@click.prevent` */
  name: string;
  /** Its text as written, each `${…}` in it one HOLE; '' for an attribute without a value */
  value: string;
  /** The value's place in the source, without its quotes */
  start: number;
  end: number;
  /** The expressions of its HOLEs, in order */
  expressions: ts.Expression[];
}

export interface StartTag {
  /** In lower case */
  tag: string;
  attributes: TagAttribute[];
}

/** A run of the template's text, or one `${…}`, and where it starts in the source */
interface Piece {
  text: string;
  at: number;
  expression?: ts.Expression;
}

/** The template's text and its `${…}`s in order. The text is the source's own, whose lines may end in `\r\n` */
const piecesOf = (template: ts.TemplateLiteral, sourceFile: ts.SourceFile): Piece[] => {
  /** After the quote or the `}` that opens the part, up to the quote or the `${` that closes it */
  const part = (node: ts.Node, close: number): Piece => {
    const at = node.getStart(sourceFile) + 1;
    return { text: sourceFile.text.slice(at, node.end - close), at };
  };
  if (ts.isNoSubstitutionTemplateLiteral(template)) return [part(template, 1)];
  const { head, templateSpans } = template as ts.TemplateExpression;
  return [
    part(head, 2),
    ...templateSpans.flatMap(({ expression, literal }) => [
      { text: HOLE, at: expression.getStart(sourceFile), expression },
      part(literal, ts.isTemplateTail(literal) ? 1 : 2),
    ]),
  ];
};

const START_TAG = /<([a-z][^\s/>]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/dg;

export const startTagsOf = (template: ts.TemplateLiteral, sourceFile: ts.SourceFile): StartTag[] => {
  const pieces = piecesOf(template, sourceFile);
  // Commented-out markup is none, and keeps its length
  const markup = pieces.map(({ text }) => text).join('');
  const text = markup.replace(/<!--[\s\S]*?(?:-->|$)/g, (comment) => ' '.repeat(comment.length));
  const starts: number[] = [];
  let length = 0;
  for (const piece of pieces) {
    starts.push(length);
    length += piece.text.length;
  }
  const pieceAt = (index: number): number => starts.findLastIndex((start) => start <= index);
  const inSource = (index: number): number => {
    const piece = pieceAt(index);
    return pieces[piece]!.at + index - starts[piece]!;
  };

  return [...text.matchAll(START_TAG)].map((tag) => {
    const from = tag.index + 1 + tag[1]!.length;
    const attributes = [...tag[2]!.matchAll(ATTRIBUTE)].map((match): TagAttribute => {
      const [start, end] = match.indices![2] ?? match.indices![3] ?? match.indices![4] ?? [match[0].length, 0];
      const value = match[2] ?? match[3] ?? match[4] ?? '';
      const first = from + start;
      const last = value ? from + end - 1 : first;
      const lastPiece = pieces[pieceAt(last)]!;
      return {
        name: match[1]!.toLowerCase(),
        value,
        start: inSource(first),
        end: lastPiece.expression && value ? lastPiece.expression.end : inSource(last) + (value ? 1 : 0),
        expressions: pieces.slice(pieceAt(first), pieceAt(last) + 1).flatMap(({ expression }) => expression ?? []),
      };
    });
    return { tag: tag[1]!.toLowerCase(), attributes };
  });
};
