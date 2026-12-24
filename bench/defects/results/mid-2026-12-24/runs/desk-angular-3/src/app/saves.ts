/** The marks of a ticket that the user can change and the server saves. */
export type Mark = 'starred' | 'unread';

/** What is known about one mark of one ticket while the tickets read from the server may be behind it. */
export interface Save {
  /** saves that have not been answered */
  readonly pending: number;
  /** the number of the newest save */
  readonly latest: number;
  /** what the user chose last; null once the server declined it */
  readonly choice: boolean | null;
  /** what the server last accepted, until the tickets read after that arrive */
  readonly accepted: { readonly save: number; readonly value: boolean } | null;
  /** the first read of the tickets that knows of every accepted save */
  readonly need: number;
}

export function begin(entry: Save | undefined, save: number, value: boolean): Save {
  return {
    accepted: null,
    need: 0,
    ...entry,
    pending: (entry?.pending ?? 0) + 1,
    latest: save,
    choice: value,
  };
}

export function accept(entry: Save, save: number, value: boolean, need: number): Save {
  const newer = !entry.accepted || save > entry.accepted.save;
  return {
    ...entry,
    pending: entry.pending - 1,
    accepted: newer ? { save, value } : entry.accepted,
    need,
  };
}

export function decline(entry: Save, save: number): Save {
  return {
    ...entry,
    pending: entry.pending - 1,
    choice: save === entry.latest ? null : entry.choice,
  };
}

/** Drops what the read number `read` has made obsolete; undefined when nothing is left to remember. */
export function settle(entry: Save, read: number): Save | undefined {
  const accepted = read >= entry.need ? null : entry.accepted;
  if (entry.pending === 0 && accepted === null) return undefined;
  return { ...entry, accepted };
}
