import { defineComponent, signal, computed, html } from 'thane';
import { expose } from '../shared/expose.js';

// A computed that calls a function which writes a signal. The write is not in the computed's own function, so
// the build accepts it (a write that is fails it: THANE418). A development build throws at the write, and whatever
// reads the computed gets the error; a production build has no check, and the write goes through.

const last = signal(0);
const record = (value: number): number => last(value);

// Its computed writes as soon as it is read: a development build does not mount it
export const WriteInComputed = defineComponent('hardening-write-in-computed', () => {
  const count = signal(1);
  const double = computed(() => record(count()) * 2);
  return html`<div>
    <p class="wc-double">${double()}</p>
    <p class="wc-last">${last()}</p>
  </div>`;
});

// Its computed writes once `count` is above 1: it mounts, and the error comes with the write
export const WriteInComputedLater = defineComponent('hardening-write-in-computed-later', () => {
  const count = signal(1);
  const double = computed(() => (count() > 1 ? record(count()) : count()) * 2);
  expose('writeInComputedLater', { count });
  return html`<div>
    <p class="wc-double">${double()}</p>
    <p class="wc-last">${last()}</p>
  </div>`;
});
