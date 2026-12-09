import { defineComponent, signal, html, when } from 'thane';
import { expose } from '../shared/expose.js';

// A hyphenated tag as the root of a branch: of a when() with two branches, and of one with one.
export const HyphenatedTag = defineComponent('hardening-hyphenated-tag', () => {
  const flag = signal(false);
  const show = signal(false);
  expose('hyphenatedTag', { flag, show });
  return html`<section class="hyphenated">
    ${when(flag(), html`<my-tag class="hyphenated-we">A</my-tag>`, html`<b class="hyphenated-we-else">B</b>`)}
    ${when(show(), html`<my-tag class="hyphenated-w">W</my-tag>`)}
  </section>`;
});
