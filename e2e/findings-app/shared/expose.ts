/**
 * Window hooks shared by the findings probes.
 *
 * A probe exposes the signals it declares under `window.__probe.<id>`, and the store's signals are under
 * `window.__probe.store`, so a test changes state with `page.evaluate`.
 */
export const expose = (id: string, handles: Record<string, unknown>): void => {
  const win = window as any;
  win.__probe ??= {};
  win.__probe[id] = handles;
};

/** Counts calls per key on `window.__counts[bucket]`, so the spec can read how often something ran. */
export const countCall = (bucket: string, key: string): void => {
  const win = window as any;
  win.__counts ??= {};
  win.__counts[bucket] ??= {};
  win.__counts[bucket][key] = (win.__counts[bucket][key] ?? 0) + 1;
};
