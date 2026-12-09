import { defineComponent, signal, html } from 'thane';

// Finding 10: a load that fails. Nothing shows it: the page stays on "loading" and the error is only uncaught.
export const Finding10 = defineComponent('finding-10', () => {
  const status = signal('loading');
  void Promise.reject(new Error('boom')).then(() => status('ready'));
  return html`<p class="f10-status">${status()}</p>`;
});
