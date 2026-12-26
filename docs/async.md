# Async Data

An app does two things with a server: it loads values, and it saves changes. Each has one form in Thane, and data
that keeps arriving has a third.

| What it is                                              | What to write                                              |
| :------------------------------------------------------ | :--------------------------------------------------------- |
| A value that is loaded: a user, a list, a search result | An async computed: `computed(async (signal) => …)`         |
| What a page is about, there before the page shows       | The page's load: `definePage(pattern, load, setup)` ([Loading a Page's Data](routing.md#loading-a-pages-data)) |
| A change that is saved: a rename, an order, a message   | An action: `action(async (…) => …)`                        |
| Values that keep arriving: a socket, a subscription     | A `signal()` that a connection writes, opened in an effect |

A signal that is written in `.then()`, or after an `await` anywhere else, is a build error
([THANE423](lint-rules.md#thane423)), and so is a load in an action that the app calls itself
([THANE436](lint-rules.md#thane436)): written by hand, a load shows an older answer that arrives late, and stays
on "loading" when the request fails. The three forms get both right, and the build checks that they are used
([What the Build Checks](#what-the-build-checks)).

The members of an async computed and of an action are listed in the
[API Reference](api-reference.md#async-computeds), and what they guarantee is written as numbered rules, each with
an example that runs, in the [Reactivity Rules](reactivity-rules.md#async-computeds).

## Loading a Value

`computed()` with an `async` function is an async computed. Its function loads the value, and the rest follows
from the signals it reads:

```typescript
import { computed, defineComponent, html, signal, when } from 'thane';

type User = { name: string };

export const Profile = defineComponent(() => {
  const id = signal(1);

  const user = computed(async (signal) => {
    const response = await fetch(`/api/users/${id()}`, { signal });
    if (!response.ok) throw new Error(`No user ${id()}`);
    return (await response.json()) as User;
  });

  return html`
    <button @click=${id(id() + 1)}>Next</button>
    ${when(user, (u) => html`<h1 class:stale=${user.loading()}>${u.name}</h1>`, {
      loading: html`<p>Loading…</p>`,
      failed: html`<p>${user.error()?.message} <button @click=${user.reload()}>Try again</button></p>`,
    })}
  `;
});
```

- **`user()`** is the last value that loaded, and `undefined` until a run has given one: its type is
  `User | undefined`. The value is kept while a later run is in flight, and when one fails.
- **`user.loading()`** is `true` from the start of a run to its end, and **`user.error()`** is what the latest run
  threw. A new run clears the error.
- **It runs when it is read**, the first time, and again when a signal its function read has changed: here, when
  `id` is written. Several writes in a row start one run. One that nothing on the page shows runs again at its next
  read, and its `loading()` is `true` from the change on. Every read is followed, before and after each `await`.
  `user.reload()` runs it again now, also while a run is in flight, which it overtakes. When a reload fails, the
  value it had stays, and `user.error()` says so.
- **The newest run wins.** When `id` changes while a request is in flight, that run is overtaken: its `signal` is
  aborted, which cancels a `fetch` that was given it, the run stops at its next `await`, and what it would have
  returned is dropped. An answer for an old id never replaces a newer one.
- **It is a computed.** One created in a setup belongs to the component and is disposed with it, which aborts its
  run. It cannot be written, and its function writes no signal.

The function is written in the call, `computed(async (signal) => …)`: the build compiles it where it stands, so
that a run goes on following what it reads after an `await`. A function given by name is followed up to its first
`await` only, and the build warns ([THANE429](lint-rules.md#thane429)).

### In a Store

An async computed in a module is shared by every component that reads it. It loads when something first reads it,
so a page that never shows it never asks for it:

```typescript
// state/session.ts
import { computed } from 'thane';

export type Session = { name: string; admin: boolean };

export const session = computed(async (signal) => {
  const response = await fetch('/api/session', { signal });
  if (!response.ok) throw new Error('Not signed in');
  return (await response.json()) as Session;
});
```

The example store loads its products this way
([E-Commerce App](examples/e-commerce-app.md#the-catalogue)).

## Showing It

`when()` is given the async computed itself, and shows it by its state: what it loaded, what shows until then, and
what shows when it failed ([An Async Computed](directives/when.md#an-async-computed)).

```typescript
html`
  ${when(session, (s) => html`<p>Signed in as ${s.name}</p>`, {
    loading: html`<p>Loading…</p>`,
    failed: html`<p>Not signed in. <button @click=${session.reload()}>Try again</button></p>`,
  })}
`;
```

The function receives what the computed loaded: `s` is a `Session`, without the `undefined`. What loaded stays on
screen while the computed loads again, and `session.loading()` is `true` meanwhile.

A binding can also read the computed as it reads any signal, where one of its states is all that is wanted:

```typescript
html`
  <span class:busy=${session.loading()}>${session()?.name ?? 'Guest'}</span>
  <small>${session.error()?.message}</small>
`;
```

**A failure is shown.** An async computed that a template shows has its failure shown too: by a `failed` template,
or by a read of its `error()` as above. The build refuses one that has neither
([THANE420](lint-rules.md#thane420)), because the page would show nothing of a request that failed. `error()` is
an `Error`, whatever the function threw: a template shows its `message`. One whose function catches its own failures,
and gives them as a part of its value, never fails and is left alone.

## One Value From Another

An async computed that needs the value of another waits for it with `await other.load()`:

```typescript
const user = computed(async (signal) => api.user(id(), signal));

const team = computed(async (signal) => {
  const { teamId } = await user.load();
  return api.team(teamId, signal);
});
```

`load()` gives the value once the run in flight has ended, the newest one when that run is overtaken, and rejects
when it failed, so `team` fails with `user`. It follows `user` as a read does: when `user` loads again, so does
`team`. Two values are waited for together with `await Promise.all([user.load(), settings.load()])`.

A plain read there, `user()`, would be `undefined` on the first run, and is a build error
([THANE427](lint-rules.md#thane427)).

## Saving a Change

`action()` is given an `async` function that changes something and saves it. Its calls never reject: what the
function threw is in the action's `error()`. What the server holds stays in the async computed that loaded it, and
the action shows the change over it with `optimistic()`:

```typescript
import { action, defineComponent, html, signal, when } from 'thane';
import { user } from '../state/user.js';

export const RenameForm = defineComponent(() => {
  const draft = signal('');

  const rename = action(async (name: string) => {
    user.optimistic((current) => ({ ...current, name })); // on screen now
    await api.rename(name);
    draft('');
  });

  return html`
    <form @submit.prevent=${rename(draft())}>
      <input bind:value=${draft} />
      <button disabled=${rename.pending()}>Save</button>
    </form>
    ${when(rename.error(), html`<p>Not saved: ${rename.error()?.message}</p>`)}
  `;
});
```

- **`rename(…)`** runs the function. The promise it returns is `true` when the function finished and `false` when
  it threw, so code that goes on after a save writes `if (await rename(name)) navigate('/users')`.
- **`rename.pending()`** is `true` from the start of a call until every call in flight has ended, and
  **`rename.error()`** is what a call threw, from its end until another call starts: a call that ends well does not
  clear what an earlier one threw.
- **A failure is shown.** It is in `error()` and nowhere else, so the build refuses an action whose `error()`
  nothing reads ([THANE421](lint-rules.md#thane421)). One whose function catches its own failures throws nothing,
  and is left alone ([AC-4](reactivity-rules.md#ac-4)).
- **An action may write a signal after an `await`**, such as the draft it empties once the save is done. A value
  it works out for the write is read where it is written, `count(count() + 1)`, and not from a variable that was
  filled before the `await`, which would undo a change made in the meantime ([THANE422](lint-rules.md#thane422)).
  What it saved is not copied into a signal: two saves in flight write their answers in the order they arrive, not
  the order they were made, and a value shown before the save has to be taken back by hand when it fails. The async
  computed and `optimistic()`, with the item's key for one item of a list, get both right.

### Showing the Result Before It Is Saved

`user.optimistic(next)`, in the function of an action, shows a value over the async computed `user` at once: the
value the save is expected to give. A value given before the computed has loaded one is shown when that is in.

- When the function **throws**, the value is removed, and `user()` is what it loaded again. There is no rollback to
  write.
- When it **returns**, `user` reloads, and the optimistic value stays until what that gives is in: the page goes
  from one to the other with no other value between them. When that reload fails, the value stays, with
  `user.error()`, until a later load gives a value.

**A value for one item of a list is given with the item's key.** Two clicks on one line of a cart start two saves,
and the line has to show the later choice in whatever order they are answered:

```typescript
export const change = action(async (id: number, quantity: number) => {
  cart.optimistic((lines) => lines.map((line) => (line.id === id ? { ...line, quantity } : line)), { key: id });
  await api.setQuantity(id, quantity);
});
```

A value given with a key takes the place of the one that is shown for that key, so one line has one optimistic
value, the latest, until the cart that is read after its save is in. When the later save throws while the earlier
one is still in flight, the earlier choice shows again: it is what that save is expected to give. Without the key
both values are kept, and the earlier choice shows again when the later save is the first to end.

The value is a function of the one it covers, `(current) => …`, which is applied over each value that loads while
the save is in flight. A value worked out from a read of the computed, `likes.optimistic((likes() ?? 0) + 1)`, is
the one that was on screen as the action started, and it would cover a newer one that loads meanwhile: the build
refuses it, and its fix is the function written out ([THANE430](lint-rules.md#thane430)).

So the function may be given a value the action did not start from. A list is mapped by its item's id, as above. When
the computed can load another thing altogether, the user of another route, the function leaves that alone:
`user.optimistic((current) => (current.id === id ? { ...current, name } : current))`. One that throws for a value it
is given later is reported and left out, and the page shows what is under it.

`optimistic()` is written in the function given to `action()`: anywhere else nothing would take the value away
again, and the build refuses it ([THANE425](lint-rules.md#thane425)). Several values over one computed, and two
actions in flight on one list, are described under [Actions](api-reference.md#actions).

## Data That Keeps Arriving

A value that keeps arriving is a plain signal. An effect opens the connection, the connection's handler writes the
signal, and `onCleanup()` closes it:

```typescript
import { effect, onCleanup, signal } from 'thane';

export const symbol = signal('THN');
export const price = signal<number | undefined>(undefined);

effect(() => {
  const socket = new WebSocket(`wss://example.com/prices/${symbol()}`);
  socket.onmessage = (event) => price(Number(event.data));
  onCleanup(() => socket.close());
});
```

The effect reads `symbol`, so a change of symbol closes the old connection and opens the new one, and an effect
created in a component's setup closes its connection with the component. A connection has no `loading()` and
`error()` of its own: the app writes a signal for each one it shows.

An async computed gives one value for a run, so a `for await` or a generator in one is a build error
([THANE426](lint-rules.md#thane426)). A source that is read with `for await`, a reply that arrives piece by piece,
is started by the user, so it is an action, which writes a signal on each turn of the loop:

```typescript
export const reply = signal('');

export const ask = action(async (question: string) => {
  reply('');
  for await (const piece of api.answer(question)) reply(reply() + piece);
});
```

## What the Build Checks

| Code                                 | What it refuses                                                                                  | What to write                                         |
| :----------------------------------- | :----------------------------------------------------------------------------------------------- | :---------------------------------------------------- |
| [THANE420](lint-rules.md#thane420)   | An async computed that a template shows, with no `failed` template and no read of its `error()`   | `when(user, ready, { loading, failed })`              |
| [THANE421](lint-rules.md#thane421)   | An action whose `error()` nothing reads                                                           | `` when(save.error(), html`<p>Not saved</p>`) ``      |
| [THANE422](lint-rules.md#thane422)   | `count(n + 1)` after an `await`, where `n` was read from `count` before it                        | `count(count() + 1)`                                  |
| [THANE423](lint-rules.md#thane423)   | A signal written in `.then()`, or after an `await`, by what is no action                          | An async computed for a load, an action for a save    |
| [THANE436](lint-rules.md#thane436)   | A load in an action that the app calls itself: from `onMount`, in a setup, as a module loads       | An async computed                                     |
| [THANE424](lint-rules.md#thane424)   | A warning: a `fetch()` in an async computed or in a page's load without its `signal`             | `fetch(url, { signal })`                              |
| [THANE425](lint-rules.md#thane425)   | `user.optimistic()` outside the function of an action                                             | The call in the function given to `action()`          |
| [THANE426](lint-rules.md#thane426)   | `for await`, a generator or `await using` in an async computed                                    | A signal that an effect's connection writes           |
| [THANE427](lint-rules.md#thane427)   | `user()` of one async computed in the function of another                                         | `await user.load()`                                   |
| [THANE429](lint-rules.md#thane429)   | A warning: an async function given to `computed()` by name                                        | Its body in the call, `computed(async (signal) => …)` |
| [THANE430](lint-rules.md#thane430)   | `likes.optimistic((likes() ?? 0) + 1)`: an optimistic value worked out from a read of its computed | `likes.optimistic((shown) => (shown ?? 0) + 1)`       |

## Moving a Load Written by Hand

A request started in `onMount`, with signals for the value and for "loading", is the load that THANE423 reports:

<!-- fails: THANE423 -->
```typescript
// ❌ Before: a late answer replaces a newer one, and a failed request leaves "Loading…" on the page
export const Profile = defineComponent(() => {
  const user = signal<User | undefined>(undefined);
  const loading = signal(true);

  return {
    template: html`${when(loading(), html`<p>Loading…</p>`, html`<h1>${user()?.name ?? ''}</h1>`)}`,
    onMount: () => {
      void fetch('/api/user')
        .then((response) => response.json())
        .then((found: User) => {
          user(found);
          loading(false);
        });
    },
  };
});
```

```typescript
// ✅ After: the value, its loading state and its failure are the async computed's
export const Profile = defineComponent(() => {
  const user = computed(async (signal) => {
    const response = await fetch('/api/user', { signal });
    if (!response.ok) throw new Error(response.statusText);
    return (await response.json()) as User;
  });

  return html`
    ${when(user, (u) => html`<h1>${u.name}</h1>`, {
      loading: html`<p>Loading…</p>`,
      failed: html`<p>${user.error()?.message}</p>`,
    })}
  `;
});
```

The signals for "loading" and for the error go, with the code that set them. A project with many such loads can
build while it moves them, with the rule as a warning in `thane.config.json`
([Lint Severities](cli.md#lint-severities)):

```json
{ "lint": { "THANE423": "warning" } }
```

← [Back to Docs](README.md)
