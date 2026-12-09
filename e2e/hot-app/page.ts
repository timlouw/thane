import { defineComponent, html } from 'thane';
import { clicks, step } from './store.js';

// A component file the page loads later (main.ts). A hot update that reaches it before then leaves it out, and it
// takes its part of that update as it loads: it then reads the store that the rest of the page reads
export const HotPage = defineComponent('hot-page', () => ({
  template: html`<p class="hot-page-text">p1 ${clicks()} by ${step}</p>
    <button class="hot-page-click" @click=${() => clicks(clicks() + step)}>click</button>`,
}));
