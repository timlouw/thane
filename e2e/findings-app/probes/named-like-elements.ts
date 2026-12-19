import { css, defineComponent, html, repeat, signal } from 'thane';

// Components declared under the names of elements of HTML, as a small set of parts is named. Each shows what it
// holds: its host is an element of its own, and not the browser's dialog, link, input, select, image or header.
const Dialog = defineComponent(() => html`<p class="nl-text">dialog</p>`);
const Link = defineComponent(() => html`<span class="nl-text">link</span>`);
const Input = defineComponent(() => html`<span class="nl-text">input</span>`);
const Select = defineComponent(() => html`<span class="nl-text">select</span>`);
const Image = defineComponent(() => html`<span class="nl-text">image</span>`);
const Header = defineComponent(() => ({
  template: html`<span class="nl-text">header</span>`,
  styles: css`
    .nl-text {
      color: rgb(21, 22, 23);
    }
  `,
}));
const Option = defineComponent<{ label: string }>(({ props }) => html`<span class="nl-text">${props.label}</span>`);

export const NamedLikeElements = defineComponent('findings-named-like-elements', () => {
  const rows = signal([{ id: 1, label: 'first option' }]);
  return html`
    <div class="nl-parts">${Dialog({})} ${Link({})} ${Input({})} ${Select({})} ${Image({})} ${Header({})}</div>
    <ul class="nl-rows">
      ${repeat(rows(), (row) => html`<li>${Option({ label: row.label })}</li>`, { key: 'id' })}
    </ul>
  `;
});
