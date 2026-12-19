/**
 * A marker that runs was not compiled: it was called in a file the compiler does not read as a component's, or
 * under another name. Each says so, and names where it belongs.
 */
import { describe, expect, test } from 'bun:test';
import { css, html, repeat, when } from './markers.js';

const where =
  " runs only inside a component's template, which the compiler turns into DOM code. " +
  'Use it in the template a defineComponent() or definePage() setup returns, under its own name.';

describe('a marker called at run time', () => {
  test('throws with its own name and where it belongs', () => {
    expect(() => html`<p>text</p>`).toThrow('[thane] html``' + where);
    expect(
      () => css`
        p {
          color: red;
        }
      `,
    ).toThrow('[thane] css``' + where);
    expect(() => when(true, {} as never)).toThrow('[thane] when()' + where);
    expect(() => repeat([1], () => ({}) as never)).toThrow('[thane] repeat()' + where);
  });
});
