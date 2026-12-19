/**
 * What a test is, and the `app` it gets: the moves a user makes on the page and the controls the fake backend
 * has (`src/flights.js`). Elements are found by their `data-testid`. Every read waits a moment for the page to
 * settle first, so a test never depends on how many turns a framework takes to show an answer.
 */

/** The five kinds of reactive-state defect a hidden test looks for */
export type Category = 'stale' | 'race' | 'stuck' | 'leak' | 'wiped';

export const CATEGORIES: Record<Category, string> = {
  stale: 'Stale UI after a state change',
  race: 'Lost update from an async race',
  stuck: 'UI stuck after a failure',
  leak: 'Leaked subscription after unmount',
  wiped: 'Optimistic value wiped by a reload',
};

export interface Test {
  name: string;
  /** The defect a failure of this test is counted as; visible tests have none */
  category?: Category;
  run(app: App): Promise<void>;
}

export interface App {
  // What a user does
  click(id: string, nth?: number): Promise<void>;
  /** clicks the first `id` element whose text contains `text` */
  clickText(id: string, text: string): Promise<void>;
  /** clicks the `id` button that is beside the `anchor` element whose text starts with `text` */
  clickNear(anchor: string, text: string, id: string): Promise<void>;
  type(id: string, value: string): Promise<void>;

  // What the page shows
  /** the element's text with its whitespace collapsed, or null when there is no such element */
  text(id: string): Promise<string | null>;
  /** the element's text contains each part */
  see(id: string, ...parts: string[]): Promise<void>;
  /** the element is missing, or its text contains none of the parts */
  notSee(id: string, ...parts: string[]): Promise<void>;
  /** the element's text is exactly this */
  reads(id: string, expected: string): Promise<void>;
  /** the texts of every `id` element, in order, are exactly these */
  rows(id: string, expected: string[]): Promise<void>;
  /** there is no `id` element */
  gone(id: string): Promise<void>;
  /** the first `id` element whose text contains `text` has the attribute with this value (null: has no such attribute) */
  attribute(id: string, text: string, name: string, expected: string | null): Promise<void>;
  /** how many `id` elements have the attribute with this value */
  countWith(id: string, name: string, value: string, expected: number): Promise<void>;
  /** what the first `id` field (an input) holds is exactly this */
  value(id: string, expected: string): Promise<void>;
  /** the first `id` element is enabled (true) or disabled (false) */
  enabled(id: string, expected: boolean): Promise<void>;

  // The backend's requests
  /** answers every flight of `key` that is in the air */
  land(key: string, value: unknown): Promise<void>;
  /** fails every flight of `key` that is in the air with an Error of this message */
  fail(key: string, message: string): Promise<void>;
  /** lands `key` if the app asked it and it is still in the air (for an answer an app may already hold) */
  landIfAsked(key: string, value: unknown): Promise<void>;
  /** there is a flight of `key` in the air */
  inAir(key: string): Promise<void>;
  /** nothing is in the air */
  nothingInAir(): Promise<void>;
  /** `key` was asked exactly `times` times since the page loaded */
  askedTimes(key: string, times: number): Promise<void>;

  // The backend's feeds
  /** gives `value` to the open feeds of `key`; a key no feed is open on gets nothing, and that is not an error */
  push(key: string, value: unknown): Promise<void>;
  /** the open feeds are exactly these keys, in any order, a key once for each feed open on it */
  feeding(expected: string[]): Promise<void>;
}
