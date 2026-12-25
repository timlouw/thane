import { For, Show, createMemo, createSignal, createStore, flush, onSettled } from "solid-js";
import { type Task, deleteTask, fetchTasks, renameTask, restoreTask, setDone } from "./api.js";

/** What a task shows: its title, its done mark, and whether it is deleted. */
type Shown = { title: string; done: boolean; deleted: boolean };
type Patch = Partial<Shown>;
type Kind = "rename" | "done" | "delete" | "restore";

/**
 * A change or an undo. `before` is what the task showed just before it was made; `undoes` is the
 * change an undo takes back.
 */
type Change = { seq: number; kind: Kind; taskId: number; before: Shown; patch: Patch; undoes?: Change };

/** A change or undo that the page still shows on top of the last list read from the server. */
type Entry = { seq: number; taskId: number; patch: Patch; air: boolean; acceptedAt: number };

type Row = { id: number; title: string; done: boolean };

type State = {
  phase: "loading" | "error" | "ready";
  loadError: string;
  list: Task[];
  overlay: Entry[];
  message: string;
  editors: { id: number; draft: string }[];
};

/** Undo can take back this many of the latest changes. */
const UNDO_LIMIT = 5;

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function failText(c: Change, text: string): string {
  const title = c.before.title;
  switch (c.kind) {
    case "rename":
      return `could not rename "${title}": ${text}`;
    case "done":
      return c.patch.done
        ? `could not mark "${title}" done: ${text}`
        : `could not mark "${title}" not done: ${text}`;
    case "delete":
      return `could not delete "${title}": ${text}`;
    case "restore":
      return `could not restore "${title}": ${text}`;
  }
}

export default function App() {
  const [st, setSt] = createStore<State>({
    phase: "loading",
    loadError: "",
    list: [],
    overlay: [],
    message: "",
    editors: [],
  });
  const [undoCount, setUndoCount] = createSignal(0);

  // Bookkeeping that no view reads.
  let clock = 0; // orders accepted saves and asked reads
  let seqNo = 0;
  let applied = 0; // clock of the newest read shown so far
  const declined = new Set<number>();
  const stack: Change[] = []; // the changes Undo can take back, oldest first

  const rows = createMemo((): Row[] => {
    if (st.phase !== "ready") return [];
    const byId = new Map<number, Shown & { id: number }>();
    for (const t of st.list) byId.set(t.id, { id: t.id, title: t.title, done: t.done, deleted: false });
    for (const e of st.overlay) {
      const cur = byId.get(e.taskId) ?? { id: e.taskId, title: "", done: false, deleted: false };
      byId.set(e.taskId, { ...cur, ...e.patch });
    }
    return [...byId.values()]
      .filter((r) => !r.deleted)
      .sort((a, b) => a.id - b.id)
      .map((r) => ({ id: r.id, title: r.title, done: r.done }));
  });

  const counts = createMemo(() => {
    const list = rows();
    return `${list.filter((r) => r.done).length} of ${list.length} done`;
  });
  const saving = createMemo(() => st.overlay.some((e) => e.air));

  const shownRow = (id: number) => rows().find((r) => r.id === id);

  /** Reads the list. Only the newest read shown counts; a read covers the saves accepted before it was asked. */
  function read(kind: "load" | "reload") {
    const asked = ++clock;
    fetchTasks().then(
      (list) => {
        if (asked <= applied) return;
        applied = asked;
        setSt((s) => {
          s.list = list;
          s.phase = "ready";
          s.loadError = "";
          let n = 0;
          while (n < s.overlay.length && !s.overlay[n].air && s.overlay[n].acceptedAt < asked) n++;
          s.overlay.splice(0, n);
        });
      },
      (err: unknown) => {
        const text = errorText(err);
        if (kind === "load") {
          setSt((s) => {
            s.phase = "error";
            s.loadError = text;
          });
        } else {
          setSt((s) => {
            s.message = `could not reload: ${text}`;
          });
        }
      },
    );
  }

  function commit(c: Change, call: () => Promise<unknown>, undo: boolean) {
    setSt((s) => {
      s.message = "";
      s.overlay.push({ seq: c.seq, taskId: c.taskId, patch: c.patch, air: true, acceptedAt: 0 });
    });
    if (!undo) {
      stack.push(c);
      if (stack.length > UNDO_LIMIT) stack.shift();
      setUndoCount(stack.length);
    }
    new Promise<unknown>((resolve) => resolve(call())).then(
      () => accepted(c),
      (err: unknown) => declinedSave(c, errorText(err)),
    );
  }

  function accepted(c: Change) {
    const at = ++clock;
    setSt((s) => {
      const e = s.overlay.find((x) => x.seq === c.seq);
      if (e) {
        e.air = false;
        e.acceptedAt = at;
      }
    });
    read("reload");
  }

  function declinedSave(c: Change, text: string) {
    declined.add(c.seq);
    if (c.undoes) {
      // the undo is taken back: its change is undoable again, in its place
      const target = c.undoes;
      if (!declined.has(target.seq)) {
        stack.push(target);
        stack.sort((a, b) => a.seq - b.seq);
        while (stack.length > UNDO_LIMIT) stack.shift();
      }
    } else {
      const i = stack.findIndex((x) => x.seq === c.seq);
      if (i >= 0) stack.splice(i, 1);
    }
    setUndoCount(stack.length);
    setSt((s) => {
      const i = s.overlay.findIndex((x) => x.seq === c.seq);
      if (i >= 0) s.overlay.splice(i, 1);
      s.message = failText(c, text);
    });
  }

  function retry() {
    setSt((s) => {
      s.phase = "loading";
      s.loadError = "";
    });
    read("load");
  }

  function setTaskDone(id: number, done: boolean) {
    flush();
    const row = shownRow(id);
    if (!row || row.done === done) return;
    commit(
      { seq: ++seqNo, kind: "done", taskId: id, before: { title: row.title, done: row.done, deleted: false }, patch: { done } },
      () => setDone(id, done),
      false,
    );
  }

  function remove(id: number) {
    flush();
    const row = shownRow(id);
    if (!row) return;
    commit(
      { seq: ++seqNo, kind: "delete", taskId: id, before: { title: row.title, done: row.done, deleted: false }, patch: { deleted: true } },
      () => deleteTask(id),
      false,
    );
  }

  function startEdit(id: number) {
    flush();
    const row = shownRow(id);
    if (!row || st.editors.some((e) => e.id === id)) return;
    setSt((s) => {
      s.editors.push({ id, draft: row.title });
    });
  }

  function setDraft(id: number, draft: string) {
    setSt((s) => {
      const e = s.editors.find((x) => x.id === id);
      if (e) e.draft = draft;
    });
  }

  function closeEditor(id: number) {
    setSt((s) => {
      const i = s.editors.findIndex((e) => e.id === id);
      if (i >= 0) s.editors.splice(i, 1);
    });
  }

  function saveEdit(id: number) {
    flush();
    const ed = st.editors.find((e) => e.id === id);
    if (!ed) return;
    const title = ed.draft.trim();
    closeEditor(id);
    const row = shownRow(id);
    if (!row || title === "" || title === row.title) return;
    commit(
      { seq: ++seqNo, kind: "rename", taskId: id, before: { title: row.title, done: row.done, deleted: false }, patch: { title } },
      () => renameTask(id, title),
      false,
    );
  }

  function undo() {
    flush();
    const c = stack.pop();
    if (!c) return;
    setUndoCount(stack.length);
    const id = c.taskId;
    const row = shownRow(id);
    const before: Shown = row
      ? { title: row.title, done: row.done, deleted: false }
      : { title: c.before.title, done: c.before.done, deleted: true };
    switch (c.kind) {
      case "rename":
        commit(
          { seq: ++seqNo, kind: "rename", taskId: id, before, patch: { title: c.before.title }, undoes: c },
          () => renameTask(id, c.before.title),
          true,
        );
        return;
      case "done":
        commit(
          { seq: ++seqNo, kind: "done", taskId: id, before, patch: { done: c.before.done }, undoes: c },
          () => setDone(id, c.before.done),
          true,
        );
        return;
      case "delete":
        commit(
          {
            seq: ++seqNo,
            kind: "restore",
            taskId: id,
            before,
            patch: { title: c.before.title, done: c.before.done, deleted: false },
            undoes: c,
          },
          () => restoreTask(id),
          true,
        );
        return;
      default:
        return;
    }
  }

  onSettled(() => read("load"));

  return (
    <main>
      <h1>Tasks</h1>
      <div data-testid="tasks">
        <Show when={st.phase === "loading"}>loading tasks</Show>
        <Show when={st.phase === "error"}>
          <p>{`tasks error: ${st.loadError}`}</p>
          <button type="button" data-testid="retry" onClick={retry}>
            retry
          </button>
        </Show>
        <Show when={st.phase === "ready" && rows().length === 0}>no tasks</Show>
        <ul>
          <For each={rows()} keyed={(r) => r.id}>
            {(row) => (
              <li>
                <span data-testid="task">
                  {row().title}
                  {row().done ? " (done)" : ""}
                </span>
                <input
                  type="checkbox"
                  data-testid="done"
                  checked={row().done}
                  onChange={(e) => setTaskDone(row().id, e.currentTarget.checked)}
                />
                <button type="button" data-testid="edit" onClick={() => startEdit(row().id)}>
                  edit
                </button>
                <button type="button" data-testid="delete" onClick={() => remove(row().id)}>
                  delete
                </button>
                <Show when={st.editors.some((e) => e.id === row().id)}>
                  <div>
                    <input
                      data-testid="title-input"
                      value={st.editors.find((e) => e.id === row().id)?.draft ?? ""}
                      onInput={(e) => setDraft(row().id, e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveEdit(row().id);
                        else if (e.key === "Escape") closeEditor(row().id);
                      }}
                    />
                    <button type="button" data-testid="save" onClick={() => saveEdit(row().id)}>
                      save
                    </button>
                    <button type="button" data-testid="cancel" onClick={() => closeEditor(row().id)}>
                      cancel
                    </button>
                  </div>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </div>
      <div>
        <button type="button" data-testid="undo" disabled={undoCount() === 0} onClick={undo}>
          {`Undo (${undoCount()})`}
        </button>
        <span data-testid="saving">{saving() ? "saving" : ""}</span>
      </div>
      <p data-testid="message">{st.message}</p>
      <p data-testid="count">{counts()}</p>
    </main>
  );
}
