import { defineComponent, html, signal, when } from 'thane';

// A template literal that reads a signal, inside the expression of a binding: `${count()}` there is part of
// that expression, and no binding of its own. The compiler took it for one, and the build failed with its own
// internal error (THANE202).
export const LiteralInText = defineComponent('hardening-literal-in-text', () => {
  const count = signal(1);
  return html`
    <p class="literal-ternary">${count() === 1 ? '1 item' : `${count()} items`}</p>
    <p class="literal-bare">${`${count()} left`}</p>
    <p class="literal-attr" title=${`${count()} in title`}>x</p>
    ${when(count() > 0, html`<p class="literal-when">${`${count()} shown`} of ${count()}</p>`)}
    <button class="literal-more" @click=${count(count() + 1)}>more</button>
  `;
});
