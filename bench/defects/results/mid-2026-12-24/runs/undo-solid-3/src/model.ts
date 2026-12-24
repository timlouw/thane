import { deleteTask, fetchTasks, renameTask, restoreTask, setDone } from './api.js';
import type { Task } from './api.js';

type Edit =
  | { field: 'title'; value: string }
  | { field: 'done'; value: boolean }
  | { field: 'present'; value: boolean };

/** One click that was saved: a change, or the undo of one */
type Change = Edit & {
  id: number;
  /** the value the task showed for this field before the click */
  before: string | boolean;
  /** the title the task showed before the click */
  name: string;
  /** the previous click on the same field of the same task */
  prev: Change | undefined;
  /** for an undo, the change it takes back */
  undoes: Change | undefined;
  declined: boolean;
  /** the number of the last read asked when the save was accepted */
  acceptedAt?: number;
  /** a read asked after the save was accepted has arrived */
  confirmed: boolean;
  /** the server's list speaks for this change now */
  retired: boolean;
};

export type View = {
  load: { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready' };
  rows: Task[];
  undoable: number;
  saving: boolean;
  message: string;
};

export const initialView: View = {
  load: { state: 'loading' },
  rows: [],
  undoable: 0,
  saving: false,
  message: '',
};

const UNDO_LIMIT = 5;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

function send(id: number, edit: Edit): Promise<unknown> {
  if (edit.field === 'title') return renameTask(id, edit.value);
  if (edit.field === 'done') return setDone(id, edit.value);
  return edit.value ? restoreTask(id) : deleteTask(id);
}

function describe(change: Change): string {
  const task = `"${change.name}"`;
  if (change.field === 'title') return `rename ${task}`;
  if (change.field === 'done') return `mark ${task} ${change.value ? 'done' : 'not done'}`;
  return `${change.value ? 'restore' : 'delete'} ${task}`;
}

export function createModel(publish: (view: View) => void) {
  let load: View['load'] = { state: 'loading' };
  let message = '';
  let saving = 0;
  let asked = 0;
  let applied = 0;
  /** the ids in the last list read */
  let listed = new Set<number>();
  /** what each task ever read holds, as far as the server has confirmed */
  const known = new Map<number, Task>();
  /** every click, in order */
  const log: Change[] = [];

  const live = () => log.filter((change) => !change.declined && !change.retired);

  function rows(): Task[] {
    const changes = live();
    const ids = new Set(listed);
    for (const change of changes) ids.add(change.id);
    const shown: Task[] = [];
    for (const id of [...ids].sort((a, b) => a - b)) {
      const task = { ...known.get(id)! };
      let present = listed.has(id);
      for (const change of changes) {
        if (change.id !== id) continue;
        if (change.field === 'title') task.title = change.value;
        else if (change.field === 'done') task.done = change.value;
        else present = change.value;
      }
      if (present) shown.push(task);
    }
    return shown;
  }

  /** what Undo can take back, oldest first: the clicks replayed as if the declined ones were never made */
  function undoStack(): Change[] {
    const stack: Change[] = [];
    for (const change of log) {
      if (change.declined) continue;
      if (change.undoes) {
        const at = stack.indexOf(change.undoes);
        if (at >= 0) stack.splice(at, 1);
      } else {
        stack.push(change);
        if (stack.length > UNDO_LIMIT) stack.shift();
      }
    }
    return stack;
  }

  function update() {
    publish({ load, rows: rows(), undoable: undoStack().length, saving: saving > 0, message });
  }

  /** drops the confirmed changes that no older unconfirmed one on the same field could override */
  function retire() {
    const waiting = new Set<string>();
    for (const change of live()) {
      const key = `${change.id} ${change.field}`;
      if (!change.confirmed) waiting.add(key);
      else if (!waiting.has(key)) {
        change.retired = true;
        const task = known.get(change.id)!;
        if (listed.has(change.id)) continue;
        if (change.field === 'title') task.title = change.value;
        else if (change.field === 'done') task.done = change.value;
      }
    }
  }

  async function read() {
    const number = ++asked;
    try {
      const tasks = await fetchTasks();
      if (number < applied) return;
      applied = number;
      listed = new Set(tasks.map((task) => task.id));
      for (const task of tasks) known.set(task.id, { ...task });
      for (const change of log) {
        if (change.acceptedAt !== undefined && change.acceptedAt < number) change.confirmed = true;
      }
      retire();
      load = { state: 'ready' };
    } catch (error) {
      if (number < applied) return;
      if (load.state === 'ready') message = `could not reload: ${reason(error)}`;
      else load = { state: 'error', message: reason(error) };
    }
    update();
  }

  async function save(change: Change) {
    saving += 1;
    log.push(change);
    message = '';
    update();
    try {
      await send(change.id, change);
      saving -= 1;
      change.acceptedAt = asked;
      void read();
    } catch (error) {
      saving -= 1;
      change.declined = true;
      retire();
      message = `could not ${describe(change)}: ${reason(error)}`;
    }
    update();
  }

  function click(task: Task, edit: Edit, undoes?: Change) {
    const before = edit.field === 'title' ? task.title : edit.field === 'done' ? task.done : !edit.value;
    const prev = log.filter((c) => c.id === task.id && c.field === edit.field && !c.declined).at(-1);
    void save({
      ...edit,
      id: task.id,
      before,
      name: task.title,
      prev,
      undoes,
      declined: false,
      confirmed: false,
      retired: false,
    });
  }

  const shown = (id: number) => rows().find((task) => task.id === id);

  return {
    start() {
      void read();
    },
    retry() {
      load = { state: 'loading' };
      update();
      void read();
    },
    toggle(id: number) {
      const task = shown(id);
      if (task) click(task, { field: 'done', value: !task.done });
    },
    remove(id: number) {
      const task = shown(id);
      if (task) click(task, { field: 'present', value: false });
    },
    rename(id: number, text: string) {
      const task = shown(id);
      const title = text.trim();
      if (task && title !== '' && title !== task.title) click(task, { field: 'title', value: title });
    },
    undo() {
      const target = undoStack().at(-1);
      if (!target) return;
      // Had a declined click never been made, the value before it is what would have been there.
      let before = target.before;
      for (let p = target.prev; p?.declined; p = p.prev) before = p.before;
      // A deleted task is not among the rows: it is named by what it would show if it were.
      const task = shown(target.id) ?? hidden(target.id);
      if (target.field === 'title') click(task, { field: 'title', value: String(before) }, target);
      else if (target.field === 'done') click(task, { field: 'done', value: Boolean(before) }, target);
      else click(task, { field: 'present', value: true }, target);
    },
  };

  function hidden(id: number): Task {
    const task = { ...known.get(id)! };
    for (const change of live()) {
      if (change.id !== id) continue;
      if (change.field === 'title') task.title = change.value;
      else if (change.field === 'done') task.done = change.value;
    }
    return task;
  }
}
