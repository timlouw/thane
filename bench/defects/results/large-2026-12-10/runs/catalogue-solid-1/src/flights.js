// The fake backend every app calls, whatever it is written in. It is plain JavaScript so that each toolchain
// can import it as it is; `src/api.js` wraps it with the names a brief gives.
//
// A request is a flight: it stays in the air until the test lands it (an answer) or fails it (an Error), so a
// test decides the order answers arrive in. A flight's key is its function's name and its arguments, strings
// bare and everything else as JSON: `fetchProducts:mugs`, `setQuantity:3,2`. Two flights with the same key that
// are both in the air are one question: landing the key answers both.
//
// A feed is a subscription: `feed(name, args, listener)` opens one and returns the function that stops it. The
// test pushes values into the open feeds of a key, and reads which feeds are open: one the page did not stop
// stays open, which is how a leaked subscription shows.

const fmt = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
const keyOf = (name, args) => `${name}:${args.map(fmt).join(',')}`;
const flights = [];
const feeds = [];

export function flight(name, args) {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  flights.push({ key: keyOf(name, args), settled: false, resolve, reject });
  return promise;
}

export function feed(name, args, listener) {
  const opened = { key: keyOf(name, args), listener, open: true };
  feeds.push(opened);
  return () => {
    opened.open = false;
  };
}

const inAir = (key) => flights.filter((f) => !f.settled && f.key === key);
const none = (key) =>
  new Error(`no flight in the air for ${key}; in the air: ${control.pending().join(' | ') || 'none'}`);

const control = {
  /** keys of the flights still in the air, oldest first, each once */
  pending: () => [...new Set(flights.filter((f) => !f.settled).map((f) => f.key))],
  /** every key ever asked, oldest first, repeats included */
  asked: () => flights.map((f) => f.key),
  land(key, value) {
    const landing = inAir(key);
    if (landing.length === 0) throw none(key);
    for (const f of landing) {
      f.settled = true;
      f.resolve(structuredClone(value));
    }
  },
  fail(key, message) {
    const failing = inAir(key);
    if (failing.length === 0) throw none(key);
    for (const f of failing) {
      f.settled = true;
      f.reject(new Error(message));
    }
  },
  /** keys of the feeds that are open, oldest first, a key once for each feed open on it */
  feeding: () => feeds.filter((f) => f.open).map((f) => f.key),
  /** every key a feed was ever opened on, oldest first, repeats included */
  fed: () => feeds.map((f) => f.key),
  /** gives `value` to every open feed of `key`; the number of feeds that got it */
  push(key, value) {
    const open = feeds.filter((f) => f.open && f.key === key);
    for (const f of open) f.listener(structuredClone(value));
    return open.length;
  },
};

globalThis.__backend = control;
