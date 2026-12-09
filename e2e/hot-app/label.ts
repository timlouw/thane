import { computed, defineComponent, html, css, signal } from 'thane';

// The file's own signal: kept when the file changes
const total = signal(0);

// A module the label loads when asked. After a hot update of the label, the page loads it for the label
const asked = signal(false);
const loaded = computed(async () => (asked() ? (await import('./more.js')).more : ''));

// The component the hot update test changes: its text and its colour. Its taps are kept when it is swapped.
export const HotLabel = defineComponent<{ n: number }>('hot-label', ({ props }) => {
  const taps = signal(0);
  const tap = () => {
    taps(taps() + 1);
    total(total() + 1);
  };
  return {
    template: html`<b class="hot-label-text">v1 ${props.n}</b>
      <button class="hot-tap" @click=${tap}>tap</button>
      <span class="hot-taps">${taps()}</span> <span class="hot-total">${total()}</span>
      <button class="hot-more" @click=${asked(true)}>more</button> <span class="hot-more-text">${loaded()}</span>
      <span class="hot-more-error">${String(loaded.error() ?? '')}</span>`,
    styles: css`
      b {
        color: rgb(0, 0, 255);
      }
    `,
  };
});
