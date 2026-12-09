import { defineComponent, signal, html } from 'thane';
import { countCall } from '../shared/expose.js';

// Finding 9: two loads started in order, the first resolving last. The older result overwrites the newer one.
export const Finding9 = defineComponent('finding-9', () => {
  const result = signal('none');
  const load = (id: string, ms: number) => {
    void new Promise<string>((resolve) => setTimeout(() => resolve(id), ms)).then((value) => {
      result(value);
      countCall('finding9', 'settled');
    });
  };
  load('first-request', 200);
  load('second-request', 20);
  return html`<p class="f9-result">${result()}</p>`;
});
