import { defineComponent, html } from 'thane';
import { visitCount, sharedMessage } from '../store.js';

export const AboutPage = defineComponent(() => {
  visitCount(visitCount() + 1);

  const setMessage = () => sharedMessage('hello from about');

  return html`
    <section data-testid="about-page">
      <h2 data-testid="page-title">About</h2>
      <p data-testid="about-text">This is the about page.</p>
      <button data-testid="about-set-message" @click=${setMessage}>Set Message</button>
      <div data-testid="about-visit-count">${visitCount()}</div>
      <div data-testid="about-shared-message">${sharedMessage()}</div>
      <div data-testid="about-spacer" style="height: 1800px;"></div>
      <p id="end" data-testid="about-end">The end</p>
    </section>
  `;
});
