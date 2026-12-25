export type Task = { id: number; title: string; done: boolean };
export function fetchTasks(): Promise<Task[]>;
export function renameTask(id: number, title: string): Promise<Task>;
export function setDone(id: number, done: boolean): Promise<Task>;
export function deleteTask(id: number): Promise<{ id: number }>;
export function restoreTask(id: number): Promise<Task>;
