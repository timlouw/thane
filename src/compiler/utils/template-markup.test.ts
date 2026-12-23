import { describe, expect, test } from 'bun:test';
import { MarkupReader, withoutComments, type MarkupPlace } from './template-markup.js';

/** Where each `•` of a template stands, which is where a `${…}` would */
const places = (template: string): MarkupPlace[] => {
  const reader = new MarkupReader();
  const pieces = template.split('•');
  return pieces.slice(0, -1).map((piece) => {
    reader.read(piece);
    return reader.place;
  });
};

describe('MarkupReader', () => {
  test('tells content, a tag, a value and a comment apart', () => {
    expect(places('<p>•</p><input • value=• class="a •" •><!-- • -->•')).toEqual([
      'content',
      'tag',
      'value',
      'value',
      'tag',
      'comment',
      'content',
    ]);
  });

  test('a > or a < in a quoted value, and a quote in an unquoted one, end nothing', () => {
    expect(places('<p title="a > b" •>•')).toEqual(['tag', 'content']);
    expect(places("<p title='<b>' •>•")).toEqual(['tag', 'content']);
    expect(places("<a href=it's •>•")).toEqual(['tag', 'content']);
  });

  test('a value of a value and more is one value up to the space', () => {
    expect(places('<a href=/items/•/edit?x=• •>')).toEqual(['value', 'value', 'tag']);
  });

  test('markup in the text of a textarea, a script or a style opens nothing', () => {
    expect(places('<textarea><b •</textarea><b •>')).toEqual(['content', 'tag']);
    expect(places('<style>a<b{•}</style>•')).toEqual(['content', 'content']);
  });

  test('gives the text without its comments, and names one that never ends', () => {
    expect(withoutComments('a<!-- b -->c<!---->d<!-->e')).toBe('acde');
    const reader = new MarkupReader();
    expect(reader.read('<p>x</p><!-- a ')).toBe('<p>x</p>');
    reader.skip('${count()}');
    reader.read(' b');
    expect(reader.unclosed).toBe('<!-- a ${count()} b');
  });
});
