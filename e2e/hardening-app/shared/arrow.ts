import { html, signal } from 'thane';

const color = signal('red');

/** A shape of SVG that another module's `<svg>` holds */
export const HardeningArrow = html`<path d="M2" fill=${color()} />`;
