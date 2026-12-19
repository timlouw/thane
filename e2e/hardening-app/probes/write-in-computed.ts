import { defineComponent, signal, computed, html } from 'thane';
import { expose } from '../shared/expose.js';
import { recordInto } from '../shared/record.js';

// A computed that calls a function, made by another module, which writes a signal. The build reads the computed's
// own function and the functions its file writes out (a write there fails it: THANE418), and not this one, so it
// accepts it. A development build throws at the write, and whatever reads the computed gets the error; a
// production build has no check, and the write goes through.

const last = signal(0);
const record = recordInto(last);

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
