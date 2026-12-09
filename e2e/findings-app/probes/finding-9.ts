import { computed, defineComponent, html, signal } from 'thane';
import { countCall } from '../shared/expose.js';

// Finding 9: two loads started in order, the first answering last. Written as an async computed, the load that
// was started last wins: the first one's run is overtaken, and what follows its `await` does not run.
export const Finding9 = defineComponent('finding-9', () => {
  const request = signal({ id: 'first-request', ms: 200 });
  const result = computed(async () => {
    const { id, ms } = request();
    countCall('finding9', 'started');
    const value = await new Promise<string>((resolve) =>
      setTimeout(() => {
        countCall('finding9', 'answered');
        resolve(id);
      }, ms),
    );
    countCall('finding9', 'afterAwait');
    return value;
  });
  return {
    template: html`
      <p class="f9-result">${result() ?? 'none'}</p>
      <p class="f9-state">${result.loading() ? 'loading' : 'idle'}</p>
      <p class="f9-error">${String(result.error() ?? 'no error')}</p>
    `,
    onMount: () => request({ id: 'second-request', ms: 20 }),
  };
});
