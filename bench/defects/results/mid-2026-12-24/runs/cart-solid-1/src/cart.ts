import { createSignal } from 'solid-js';
import { fetchCart, setQuantity, type CartLine } from './api.js';

export type ShownLine = CartLine;

export type View = {
  loaded: boolean;
  loadError: string | null;
  lines: ShownLine[];
  status: string;
};

type Line = {
  id: number;
  title: string;
  price: number;
  /** the quantity the server last gave */
  server: number;
  /** the user's latest choice, while it is not yet confirmed by a read */
  chosen: number | null;
  /** number of the latest change of this line */
  change: number;
  saving: number;
  /** the first cart read asked after the last accepted save */
  readAfter: number;
};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createCart() {
  let lines: Line[] = [];
  let loaded = false;
  let loadError: string | null = null;
  let failure = '';
  let saving = 0;
  /** reads are numbered in the order they are asked */
  let asked = 0;
  /** the number of the newest read whose answer is shown */
  let applied = 0;

  const current = (): View => ({
    loaded,
    loadError,
    status: saving > 0 ? 'saving' : failure,
    lines: lines
      .map((line) => ({
        id: line.id,
        title: line.title,
        price: line.price,
        quantity: line.chosen ?? line.server,
      }))
      .filter((line) => line.quantity > 0),
  });

  const [view, setView] = createSignal<View>(current());

  /** a choice is done with once all saves have answered and a read asked after them is in */
  const settle = (line: Line) => {
    if (line.saving === 0 && applied >= line.readAfter) line.chosen = null;
  };

  const apply = (answer: CartLine[], read: number) => {
    const known = new Map(lines.map((line) => [line.id, line]));
    const next = answer.map((given): Line => {
      const line = known.get(given.id) ?? {
        id: given.id,
        title: given.title,
        price: given.price,
        server: given.quantity,
        chosen: null,
        change: 0,
        saving: 0,
        readAfter: 0,
      };
      known.delete(given.id);
      line.title = given.title;
      line.price = given.price;
      // a read asked before a save was accepted is older than that acceptance
      if (read >= line.readAfter) line.server = given.quantity;
      return line;
    });
    // lines the answer no longer has stay in their place, at quantity 0 on the server
    lines.forEach((line, index) => {
      if (!known.has(line.id)) return;
      if (read >= line.readAfter) line.server = 0;
      next.splice(index, 0, line);
    });
    lines = next;
    applied = read;
    loaded = true;
    loadError = null;
    lines.forEach(settle);
  };

  const read = (isLoad: boolean) => {
    const number = ++asked;
    fetchCart().then(
      (answer) => {
        if (number < applied) return;
        apply(answer, number);
        setView(current());
      },
      (error: unknown) => {
        if (number < applied) return;
        if (!isLoad) failure = `could not refresh: ${messageOf(error)}`;
        else if (!loaded) loadError = messageOf(error);
        setView(current());
      },
    );
  };

  const change = (id: number, by: number) => {
    const line = lines.find((candidate) => candidate.id === id);
    if (!line) return;
    const quantity = (line.chosen ?? line.server) + by;
    if (quantity < 0) return;
    const number = ++line.change;
    line.chosen = quantity;
    line.saving++;
    saving++;
    failure = '';
    setView(current());
    setQuantity(id, quantity).then(
      (saved) => {
        line.saving--;
        saving--;
        line.server = saved.quantity;
        line.readAfter = asked + 1;
        read(false);
        setView(current());
      },
      (error: unknown) => {
        line.saving--;
        saving--;
        failure = `could not save: ${messageOf(error)}`;
        if (number === line.change) line.chosen = null;
        else settle(line);
        setView(current());
      },
    );
  };

  const refresh = () => {
    failure = '';
    setView(current());
    read(false);
  };

  const retry = () => {
    failure = '';
    loadError = null;
    setView(current());
    read(true);
  };

  read(true);

  return { view, change, refresh, retry };
}
