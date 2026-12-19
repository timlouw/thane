import type { App } from '../../harness/app.ts';

export type Task = { id: number; title: string; done: boolean };

export const TASKS: Task[] = [
  { id: 1, title: 'Buy milk', done: false },
  { id: 2, title: 'Walk the dog', done: true },
  { id: 3, title: 'Pay rent', done: false },
  { id: 4, title: 'Call mum', done: true },
  { id: 5, title: 'Fix the bike', done: false },
];
export const ROWS = ['Buy milk', 'Walk the dog (done)', 'Pay rent', 'Call mum (done)', 'Fix the bike'];

/** the list with changes: `server({ 1: { done: true }, 3: null })` has Buy milk done and no Pay rent */
export const server = (changes: Record<number, Partial<Task> | null>): Task[] =>
  TASKS.filter((task) => changes[task.id] !== null).map((task) => ({ ...task, ...changes[task.id] }));
/** the rows of the list with changes, as the page shows them */
export const shows = (changes: Record<number, Partial<Task> | null>): string[] =>
  server(changes).map((task) => (task.done ? `${task.title} (done)` : task.title));
/** one task as the server answers a save of it: `task(1, { done: true })` */
export const task = (id: number, change: Partial<Task> = {}): Task => ({
  ...TASKS.find((one) => one.id === id)!,
  ...change,
});

/** the tasks loaded */
export async function loaded(app: App, tasks: Task[] = TASKS): Promise<void> {
  await app.land('fetchTasks:', tasks);
}

/** renames a task in its row's editor */
export async function rename(app: App, title: string, to: string): Promise<void> {
  await app.clickNear('task', title, 'edit');
  await app.type('title-input', to);
  await app.click('save');
}

/** a save accepted, and the list read after it answered */
export async function saved(app: App, key: string, answer: unknown, tasks: Task[]): Promise<void> {
  await app.land(key, answer);
  await app.land('fetchTasks:', tasks);
}
