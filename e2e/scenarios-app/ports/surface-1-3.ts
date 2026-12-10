// S-surface-1, rejected variant 3 (SNAPSHOT_INITIALIZER): a signal that starts from a read of another signal
import { defineComponent, html, signal } from 'thane';

export const Surface1V3 = defineComponent('rs-surface-1-3', () => {
  const form = signal({ email: 'a@x' });
  const email = signal(form().email);
  return html`<p @click=${form({ email: 'b@x' })}>${email()}</p>`;
});
