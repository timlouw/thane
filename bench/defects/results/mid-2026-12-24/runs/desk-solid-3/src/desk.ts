import { createMemo, createSignal } from "solid-js";
import { fetchTickets, markRead, setStarred, type Ticket } from "./api.js";

type Field = "starred" | "unread";

/** One change the user made. `after` is the number of the read asked when the server accepted it. */
interface Save {
  id: number;
  value: boolean;
  status: "pending" | "accepted" | "declined";
  after: number;
}

/** What a mark shows, given the server's last value (from read number `read`) and the saves of it. */
function shown(saves: Save[] | undefined, server: boolean, read: number): boolean {
  if (!saves) return server;
  const unread = saves.filter((s) => s.status === "accepted" && s.after > read);
  if (unread.length === 0 && !saves.some((s) => s.status === "pending")) return server;
  const latest = saves[saves.length - 1]!;
  if (latest.status !== "declined") return latest.value;
  // the latest choice was declined: the last one the server accepted, if not read yet
  unread.sort((a, b) => b.after - a.after);
  return unread[0]?.value ?? server;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The tickets as the page shows them: what the server last gave, under the user's unconfirmed choices. */
export function createDesk() {
  const [server, setServer] = createSignal<{ read: number; list: Ticket[] } | null>(null);
  const [marks, setMarks] = createSignal<Record<string, Save[]>>({});
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal("");
  let reads = 0;
  let saveIds = 0;

  /** asks for the tickets and returns the number of this read; `first` is the load the page waits for */
  function load(first = false): number {
    const read = ++reads;
    fetchTickets().then(
      (list) => {
        // an answer to an older question never replaces a newer one
        setServer((previous) => (previous && previous.read > read ? previous : { read, list }));
        setLoadError(null);
      },
      (error: unknown) => {
        if (first) setLoadError(messageOf(error));
        else setNotice(`could not refresh: ${messageOf(error)}`);
      },
    );
    return read;
  }

  const tickets = createMemo<Ticket[] | null>(() => {
    const current = server();
    if (!current) return null;
    const saves = marks();
    return current.list.map((t) => ({
      id: t.id,
      subject: t.subject,
      starred: shown(saves[`starred:${t.id}`], t.starred, current.read),
      unread: shown(saves[`unread:${t.id}`], t.unread, current.read),
    }));
  });

  function save(field: Field, ticket: number, value: boolean) {
    const key = `${field}:${ticket}`;
    const id = ++saveIds;
    const settle = (status: Save["status"], after: number) =>
      setMarks((all) => ({
        ...all,
        [key]: all[key]!.map((s) => (s.id === id ? { ...s, status, after } : s)),
      }));
    setMarks((all) => ({ ...all, [key]: [...(all[key] ?? []), { id, value, status: "pending", after: 0 }] }));

    const request: Promise<unknown> = field === "starred" ? setStarred(ticket, value) : markRead(ticket);
    request.then(
      () => settle("accepted", load()),
      (error: unknown) => {
        settle("declined", 0);
        const what = field === "starred" ? "save star" : "mark read";
        setNotice(`could not ${what}: ${messageOf(error)}`);
      },
    );
  }

  return {
    tickets,
    loadError,
    notice,
    start: () => {
      load(true);
    },
    retry: () => {
      setLoadError(null);
      load(true);
    },
    refresh: () => {
      setNotice("");
      load();
    },
    toggleStar: (id: number) => {
      const ticket = tickets()?.find((t) => t.id === id);
      if (!ticket) return;
      setNotice("");
      save("starred", id, !ticket.starred);
    },
    read: (id: number) => {
      if (tickets()?.find((t) => t.id === id)?.unread) save("unread", id, false);
    },
  };
}

export type Desk = ReturnType<typeof createDesk>;
