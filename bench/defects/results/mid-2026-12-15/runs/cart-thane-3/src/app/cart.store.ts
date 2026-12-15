import { action, computed, signal } from 'thane';
import { fetchCart, setQuantity } from '../api.js';

type Line = { id: number; title: string; price: number; quantity: number };
type Choice = { quantity: number; inflight: number; needSeq: number };

const server = signal<Line[]>([]);
export const phase = signal<'loading' | 'error' | 'ready'>('loading');
export const loadError = signal('');
const choices = signal<Record<number, Choice>>({});
const savesInAir = signal(0);
const lastFailure = signal('');

let seqStarted = 0;
let seqApplied = 0;

export const lines = computed(() =>
  server()
    .map((line) => {
      const choice = choices()[line.id];
      return choice ? { ...line, quantity: choice.quantity } : line;
    })
    .filter((line) => line.quantity > 0),
);
export const total = computed(() => lines().reduce((sum, line) => sum + line.price * line.quantity, 0));
export const count = computed(() => lines().reduce((sum, line) => sum + line.quantity, 0));
export const status = computed(() => (savesInAir() > 0 ? 'saving' : lastFailure()));

const setChoice = (id: number, next: Choice | undefined) => {
  const copy = { ...choices() };
  if (next) copy[id] = next;
  else delete copy[id];
  choices(copy);
};

export const load = action(async (first: boolean) => {
  const seq = ++seqStarted;
  if (first) {
    phase('loading');
    loadError('');
  }
  lastFailure('');
  try {
    const answer = await fetchCart();
    if (seq < seqApplied) return;
    seqApplied = seq;
    server(answer);
    const copy = { ...choices() };
    for (const key of Object.keys(copy)) {
      const choice = copy[Number(key)]!;
      if (choice.inflight === 0 && choice.needSeq <= seq) delete copy[Number(key)];
    }
    choices(copy);
    if (first) phase('ready');
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (first) {
      phase('error');
      loadError(message);
    } else {
      lastFailure(`could not refresh: ${message}`);
    }
  }
});

export const change = action(async (id: number, delta: number) => {
  const line = lines().find((l) => l.id === id);
  if (!line) return;
  const quantity = Math.max(0, line.quantity + delta);
  const before = choices()[id];
  setChoice(id, { quantity, inflight: (before?.inflight ?? 0) + 1, needSeq: before?.needSeq ?? 0 });
  lastFailure('');
  savesInAir(savesInAir() + 1);
  let ok = false;
  try {
    await setQuantity(id, quantity);
    ok = true;
  } catch (e) {
    lastFailure(`could not save: ${e instanceof Error ? e.message : String(e)}`);
  }
  savesInAir(savesInAir() - 1);
  const now = choices()[id]!;
  if (ok) {
    setChoice(id, { ...now, inflight: now.inflight - 1, needSeq: seqStarted + 1 });
    void load(false);
  } else if (now.inflight - 1 === 0) {
    setChoice(id, undefined);
  } else {
    setChoice(id, { ...now, inflight: now.inflight - 1 });
  }
});
