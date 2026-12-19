# Tasks

Build a list of tasks that is edited in place, with undo: every change shows at once and is saved on the server, the list is then read from the server again, and the latest changes can be taken back.

## The API (`src/api.js`, given; do not change it)

- `fetchTasks(): Promise<{ id: number; title: string; done: boolean }[]>`: every task, in the order of their ids. May reject with an `Error`.
- `renameTask(id: number, title: string): Promise<{ id: number; title: string; done: boolean }>`: saves a task's title. May reject with an `Error` (the server declined).
- `setDone(id: number, done: boolean): Promise<{ id: number; title: string; done: boolean }>`: saves whether a task is done. May reject with an `Error`.
- `deleteTask(id: number): Promise<{ id: number }>`: deletes a task. May reject with an `Error`.
- `restoreTask(id: number): Promise<{ id: number; title: string; done: boolean }>`: brings a deleted task back as it was when it was deleted. May reject with an `Error`.

Answers take an unknown time and can arrive in any order.

## What the page must do

Elements the tests look for carry these `data-testid`s. Text in quotes must appear exactly as written.

1. **Tasks**, `tasks`.
   - Ask `fetchTasks()` when the page loads. Until its first answer arrives: `loading tasks`.
   - If that fails: `tasks error: <message>`, and a button `retry` that asks again (`loading tasks` until the answer).
   - Then one row per task, in the order of their ids. Each row sits in an element of its own (a list item, say) that holds an element `data-testid="task"` reading the task's title, followed by ` (done)` when the task is done (`Pay rent (done)`), and beside that element a checkbox `done` (checked when the task is done), a button `edit` and a button `delete`.
   - No tasks: `no tasks`.
2. **Changes.** There are three kinds, each made on a task's row:
   - **Toggle**: clicking `done` marks the task done, or not done. It is saved with `setDone(id, done)`.
   - **Delete**: `delete` removes the task. It is saved with `deleteTask(id)`.
   - **Rename**: `edit` opens an editor in the row, beside its `task` element (which stays on the page, and shows the task as usual): an input `title-input` that starts with the task's title, a button `save` and a button `cancel`. Save (or Enter in the input) closes the editor and renames the task to what the input holds, trimmed, saved with `renameTask(id, title)`; when that is empty, or is the title the task has, it is no change. Cancel (or Escape in the input) closes the editor and changes nothing. The editor closes only by save or cancel, and the input holds what the user typed into it: nothing that arrives in the meantime changes it.

   A change shows at once, before the server answers: in its row and in the count (a deleted row disappears at once). When the server accepts, the page asks `fetchTasks()` again and shows that answer when it arrives. When the server declines, the change is taken back on its own: the task shows what it would show had that change never been made (a deleted row comes back in its place), and every other change, earlier or later, stays. A change keeps the value it set: a toggle that marked a task not done still marks it not done, whatever happens to a toggle before it.
3. **What a changed task shows.** From a change until the list read after its save arrives, the task shows what the user chose: no answer that arrives in between may change it, and it does not go back to the old value for a moment when the save is accepted. Changes can be made while earlier saves are in the air, of the same task or of others: every change is saved, and a task shows its latest choice whatever order the answers arrive in.
4. **Undo**, a button `undo` reading `Undo (<n>)`, where `<n>` is how many changes it can take back. It is disabled at `Undo (0)`.
   - It can take back the five latest changes that have not been taken back: a sixth change drops the oldest of them for good: it cannot be taken back, even after later undos.
   - A click takes back the latest of them, whether or not its save has answered: the task shows at once what it showed before that change (a deleted row comes back in its place), and the undo is saved as a change of its own: `renameTask(id, <the title before>)`, `setDone(id, <the mark before>)`, or `restoreTask(id)` for a delete. It is shown, saved and read again as any change is. An undo cannot itself be taken back.
   - When a save is declined, what Undo can take back is as it would be had that click never been made: a declined change is no longer in it, and the change a declined undo took back is in it again, in its place.
5. **Saving**, `saving`: reads `saving` while any save is in the air, and nothing otherwise.
6. **Message**, `message`. After a declined save it reads what could not be saved and the server's message, naming the task by the title it showed before that change:
   - `could not rename "Buy milk": <message>`
   - `could not mark "Buy milk" done: <message>`, `could not mark "Buy milk" not done: <message>`
   - `could not delete "Buy milk": <message>`, `could not restore "Buy milk": <message>`

   After a read that follows a save fails: `could not reload: <message>`, and the rows stay as they are. The message stays until the next change or undo is made. Otherwise it is empty.
7. **Count**, `count`: `<d> of <n> done`, where `<n>` is the number of rows shown and `<d>` the number of them that are done (`2 of 5 done`). It follows what the rows show, at once. Before the first answer and after a failed first load: `0 of 0 done`.
