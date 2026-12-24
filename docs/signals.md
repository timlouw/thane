# Signals

Signals are the core reactive primitive in Thane. A signal holds a value and notifies subscribers when it changes. The runtime uses push-based notification: a write notifies its subscribers synchronously, and a write made while subscribers are running is notified after they finish.

## Creating a Signal

```typescript
import { signal } from 'thane';

const count = signal(0);
```

## Reading a Signal

Call with no arguments to read:

```typescript
count(); // 0
```

Inside `computed()` or `effect()`, reading a signal automatically tracks it as a dependency. A template
follows the signals it reads itself (`${count()}`).

A read anywhere else gives the value as it is at that moment. A component's setup runs once, so a variable it
fills from a signal keeps that first value:

```typescript
const count = signal(0);
const double = count() * 2; // 0, whatever count becomes
const live = computed(() => count() * 2); // follows count
```

A template that shows such a variable (`${double}`) fails the build
([THANE417](lint-rules.md#thane417)): read the signal in the template, or make the variable a `computed`.
A value that is meant to be read once is written with [`untrack()`](#untrack).

## Writing a Signal

Call with a value to write:

```typescript
count(5); // sets count to 5, notifies subscribers
```

Writes only notify when the value actually changes (compared with `Object.is`):

```typescript
count(5);
count(5); // no notification — same value
```

An array or an object that is changed in place is the value it was. Write a new one, which the build asks for
([THANE434](lint-rules.md#thane434)):

```typescript
items([...items(), item]);
items(items().filter((one) => one.id !== id));
items(items().map((one) => (one.id === id ? { ...one, done: true } : one)));
```

## Read-Only Signals

`ReadonlySignal<T>` is a signal that can be read and subscribed to, but not written: a `computed()` is one, and so is a
signal handed out by a store that keeps its writes to itself. `Signal<T>` is a `ReadonlySignal<T>` that can be written too,
so it goes where a `ReadonlySignal<T>` is asked for, but not the other way round: a `computed()` where a `Signal<T>` is
asked for is a type error.

```typescript
const count = signal(0);
const doubled = computed(() => count() * 2);
const view: ReadonlySignal<number> = count; // ✅
const write: Signal<number> = doubled;      // ❌ type error: a computed cannot be written
```

A computed called with an argument, `doubled(10)`, writes nothing, and fails the build
([THANE419](lint-rules.md#thane419)): write the signal it reads, `count(5)`.

## Subscribing Manually

Use `.subscribe()` for explicit observation outside of `computed`/`effect`:

```typescript
const unsubscribe = count.subscribe((value) => {
  console.log('Count is now:', value);
});
// subscriber is called immediately with the current value

// Optionally skip the initial call:
const unsub = count.subscribe((value) => {
  console.log('Changed to:', value);
}, true); // true = skip initial

// Clean up when done
unsubscribe();
```

`.subscribe()` returns an unsubscribe function. Calling it removes the listener immediately.

### Writes Inside Subscribers

A subscriber (or effect) may write other signals. The new value is stored at once, so a read sees it, but its notification waits until every subscriber of the signal being notified has run. The waiting signals are then notified one after the other, each one's own follow-up writes being notified before the next signal's subscribers run. A signal set several times in one such cascade is notified once, with its last value.

```typescript
const a = signal(0);
const b = signal(0);

a.subscribe((v) => b(v * 10), true); // writes b while a is notifying
a.subscribe((v) => console.log('a2 sees b =', b()), true);
b.subscribe((v) => console.log('b is now', v), true);

a(1);
// "a2 sees b = 10"  (b already holds its new value)
// "b is now 10"     (b's subscribers run after a's)
```

---

## Computed Signals

`computed()` creates a derived signal that auto-tracks dependencies and re-evaluates lazily.

```typescript
import { signal, computed } from 'thane';

const firstName = signal('John');
const lastName = signal('Doe');
const fullName = computed(() => `${firstName()} ${lastName()}`);

fullName(); // 'John Doe'

firstName('Jane');
fullName(); // 'Jane Doe'
```

Computed signals:

- **First value at once** — the function runs as the computed is made.
- **Pull-on-read** — a dependency that notifies marks the computed dirty. A computed that nothing subscribes to computes again at its next read, and if nobody reads it, no work is done. One with subscribers (a template binding is one) computes again when the notification is over, and notifies them when its value has changed. A computed over two computeds that share a source (a diamond) notifies its own subscribers once, with the final value.
- **Differential tracking** — if a re-evaluation reads different signals than before, subscriptions are updated automatically. New deps are added, old deps are removed.
- **Subscribe** — computeds expose `.subscribe()` just like regular signals.
- **Errors** — when the function throws, a read of the computed throws that error, at each read until a dependency changes. A subscriber is given values, so it keeps the last one: a template binding goes on showing it, and the error is reported once the notification is over (asynchronously, via `queueMicrotask`), unless something that reads the computed was given it.

A read is always fresh. Inside a `batch()` function, and while subscribers run, a source can have changed without having notified the computed yet; a computed read there computes again when any signal was written since it last computed:

```typescript
import { signal, computed, batch } from 'thane';

const price = signal(10);
const doubled = computed(() => price() * 2);

batch(() => {
  price(20);
  doubled(); // 40
});
```

Its subscribers are still notified once, with the final value, after the batch or the cascade.

With an `async` function, `computed()` is an async computed: a value that is loaded, with `loading()` and
`error()` ([Async Data](async.md)).

### A Computed Writes No Signal

A computed works out its value from the signals it reads, and writes none: a write there would happen whenever
something reads the computed. A write in its function fails the build ([THANE418](lint-rules.md#thane418)), and
so does one that a function of the app makes when the computed calls it. A write that the build does not follow, two
calls deep or in a package, throws in a development build, which makes it an error of the computed's function. A value
that depends on other signals is a computed of its own, any other signal is written in the handler or action that
makes the change, and a side effect is an [effect](#effects):

<!-- fails: THANE418 -->
```typescript
// ❌ reading `double` writes `last`
const count = signal(0);
const last = signal(0);
const double = computed(() => {
  last(count());
  return count() * 2;
});
```

```typescript
import { signal, computed, effect } from 'thane';

const count = signal(0);
const double = computed(() => count() * 2);
const last = computed(() => count());

effect(() => {
  document.title = `Count: ${count()}`;
});
```

### A Computed Makes No Signals

A computed's function can run more often than the signals it reads change: a read while subscribers run computes
again when any signal was written since ([above](#computed-signals)). For the same signals it gives an equal value
each time, so nothing shows, unless it makes something that is meant to be kept. A signal made in the function is
made again, with its first value, and what was written to the one before it is lost. So the build refuses a
`signal()`, `computed()`, `linked()` or `effect()` made in the function of a computed or a linked signal, and in a
callback that function runs ([THANE432](lint-rules.md#thane432)):

<!-- fails: THANE432 -->
```typescript
// ❌ a write to a row's signal would be lost when `rows` computes again
const items = signal([{ id: 1, done: false }]);
const rows = computed(() => items().map((item) => signal(item)));
```

Signals are made once, where their values arrive: in a setup, in a store module, or in the function of the
[async computed](async.md) that loads them, which runs once for a load.

```typescript
// ✅ made once, with the list
const rows = signal([{ id: 1, done: false }].map((item) => signal(item)));

// ✅ made once for a load
export const loaded = computed(async (abort) => (await api.items(abort)).map((item) => signal(item)));
```

The same holds for anything else whose identity matters, such as an object that a later write changes in place: a
computed gives values, worked out from signals. The build reads the computed's own function: a signal made in a
function that it calls is made again all the same, and is not reported.

### A Computed Reads What Is Declared Before It

A computed works out its first value as it is made, and so does a [linked signal](#linked-signals). A `const` or a
`let` declared after it does not exist yet, so a read of one throws JavaScript's
`ReferenceError: Cannot access 'b' before initialization`. The build refuses the read, with both names
([THANE431](lint-rules.md#thane431)), also in a branch that the first run might not take:

<!-- fails: THANE431 -->
```typescript
// ❌ `b` does not exist when `a` works out its value
const a = computed(() => b() + 1);
const b = computed(() => count() * 2);
```

```typescript
// ✅ declared in the order they are read
const b = computed(() => count() * 2);
const a = computed(() => b() + 1);
```

Two computeds that read each other are refused whichever comes first: they are a cycle, and one of them is worked
out from the signals both read instead.

### Disposing a Computed

```typescript
const doubled = computed(() => count() * 2);

// Later, when no longer needed:
doubled.dispose();
```

`.dispose()` unsubscribes from all tracked dependencies and prevents further re-evaluation.

---

## Linked Signals

`linked()` creates a signal that starts from a computation and can be written. It holds what was written until a
signal its function reads changes, and then it holds the function's value again:

```typescript
import { signal, linked } from 'thane';

const user = signal({ id: 1, name: 'Ada' });
const name = linked(() => user().name);

name(); // 'Ada'

name('Ada L.'); // what was typed over it
name(); // 'Ada L.'

user({ id: 2, name: 'Grace' }); // another user is loaded
name(); // 'Grace'
```

It is a `Signal<T>`: `bind:value` and `bind:checked` take it, and so does a prop that a child writes. A form field
that starts from loaded data is one, and so is a selection that goes back to the first item when its list changes:

```typescript
export const EditUser = defineComponent(() => {
  const name = linked(() => user()?.name ?? '');
  return html`<input bind:value=${name} />`;
});

// The chosen tab is the first one again when the tabs change
const chosen = linked(() => tabs()[0]?.id);
```

It takes the place of an effect that copies one signal into another. That effect holds two values that agree only
after it has run, and it is a write a reader has to find; a linked signal says where its value comes from in its
declaration. In a component's setup the build refuses the effect, and a signal whose first value is read from
another, `signal(user().name)`, which never follows it ([THANE417](lint-rules.md#thane417)):

```typescript
// ❌ a signal, and an effect that writes it
const name = signal('');
effect(() => {
  name(user()?.name ?? '');
});

// ✅ one signal that starts from the user
const name = linked(() => user()?.name ?? '');
```

Linked signals:

- **Start again at every change of a source.** A signal the function read that has a new value gives the linked
  signal the function's value, also when that value is the one the function gave before. A user that is loaded
  again after a save puts the saved name in the field, whatever was typed since. A source written with the value it
  already has did not change, and what was written stays.
- **Follow a prop through the signals its value reads.** For the child of `NameField({ name: user().name })`,
  `linked(() => props.name)` starts again when `user` changes. To start again only when one part of an object
  changes, read the part through a computed, which changes when its value does:
  `const name = computed(() => user().name)` and `NameField({ name: name() })`.
- **Follow what the function read last.** Like a computed, a run that reads other signals than the run before
  follows those.
- **Run when a source changes, read or not.** A computed waits for a read; a linked signal has to drop what was
  written at the moment its source changes, so its function runs then. Keep the function to working out a value.
- **Are always current.** Inside a `batch()` and while subscribers run, a read after a source was written gives the
  function's value, and a write made after the source's write stays. Its subscribers are notified once, with the
  final value.
- **Write no signal** in their function, as [a computed writes none](#a-computed-writes-no-signal): a write there
  fails the build ([THANE418](lint-rules.md#thane418)), and one made by a function it calls throws in a development
  build.
- **Errors.** A function that throws when the signal is created throws from `linked()`. One that throws when a
  source changes leaves the signal with the value it held, and the error is reported once the notification is over
  (asynchronously, via `queueMicrotask`). It follows what the function had read by then, and runs again when that changes.

A linked signal created in a component's setup stops following its sources when the component is destroyed
([Ownership](#ownership)). Anywhere else, `name.dispose()` stops it: it is a plain signal from then on, with the
value it holds.

---

## Effects

`effect()` runs a side-effect function and re-runs it whenever any signal read inside changes.

```typescript
import { signal, effect } from 'thane';

const name = signal('world');

const dispose = effect(() => {
  console.log(`Hello, ${name()}!`);
});
// logs: "Hello, world!"

name('Thane');
// logs: "Hello, Thane!"

dispose(); // stops the effect
```

Effects:

- Run **immediately** on creation (captures initial dependencies).
- **Auto-track** signals — if a re-run reads different signals, the dependency set updates.
- Return a **dispose function** — call it to stop the effect and unsubscribe from all dependencies.
- **Survive errors** — if the effect function throws, the error is surfaced asynchronously via `queueMicrotask` but the effect stays alive and continues tracking.

### When an Effect Runs Again

An effect does not run in the middle of a notification. A signal it reads that changes puts it in a queue, and the
queue is run when that signal has notified everything else: its subscribers, the signals their writes changed, and
the computeds. So the effect runs after the bindings of the signal have written the page, and it runs **once** for
all the writes made by then, however many of the signals it reads have changed:

```typescript
const first = signal('John');
const last = signal('Doe');
effect(() => console.log(`${first()} ${last()}`)); // logs "John Doe"

batch(() => {
  first('Jane');
  last('Smith');
}); // logs "Jane Smith", once

first('Ada');
last('Lovelace'); // two writes without a batch: logs "Ada Smith", then "Ada Lovelace"
```

- An effect runs again only when a signal was written since its last run started. A second signal of the same
  batch that notifies it, or a computed over a signal it also reads, asks for a run that has nothing new to read,
  and that run is left out.
- A write the effect makes is notified when its run has ended, like a write inside a subscriber. An effect that writes
  a signal it reads runs again, the first run included, until a run writes no other value.
- Effects that read the same signals run in the order they were created. The order of two effects is not otherwise
  something to build on: a signal notifies its effects in the order they last subscribed to it, and an effect
  subscribes again each time it runs, so one that has run alone since then comes after the others. An effect that
  needs what another works out reads a `computed()`, or a signal the other writes.
- In a `batch()` the signals are notified one after the other, and the effect runs after the first of them that it
  reads. It reads every value the batch wrote. What the subscribers of the signals notified after that one write (a
  text in the page bound to `last`, above) is written after the effect has run.

A `.subscribe()` subscriber is not queued: it is called during the notification, in the order the subscribers were
added, once for each signal that changed.

### Cleaning Up Between Runs

A run cleans up after itself with `onCleanup()`: the function it registers runs before the next run, and when the
effect is disposed. A `computed()`, `linked()` or `effect()` the run creates is disposed then too:

```typescript
effect(() => {
  const id = setInterval(tick, delay());
  onCleanup(() => clearInterval(id)); // a new delay() starts a new interval, and the old one stops
});
```

`onCleanup()` is called where the thing to clean up is made, as often as there are things, and by a function the
run calls as well as by the run itself. The functions of one run are run in the order they were registered. One that throws is reported, and the others run.

What the effect's function returns is not used, so a cleanup that is returned, as React's `useEffect` and Svelte's
`$effect` have it, would never be called. It fails the build ([THANE428](lint-rules.md#thane428)):

<!-- fails: THANE428 -->
```typescript
// ❌ the function that is returned is never called: the intervals pile up
effect(() => {
  const id = setInterval(tick, delay());
  return () => clearInterval(id);
});
```

### Writing a Signal the Effect Reads

An effect follows every signal it reads, the one it writes too. This one counts the searches, and reads the
count to add to it:

<!-- fails: THANE435 -->
```typescript
const query = signal('');
const searches = signal(0);

effect(() => {
  query(); // follows query
  searches(searches() + 1); // reads searches, so it follows searches as well, and writes it
});
```

Its own write runs it again, that run writes another value, and so on without end: a
[circular dependency](#circular-dependencies) of one signal. The build refuses a write that is always another value
([THANE435](lint-rules.md#thane435)): the value read with something added to it, turned round with `!`, or in a new
array or object. An effect whose write comes to rest is fine, such as one that keeps a number within its limit
(`count(Math.min(count(), 10))`): it runs once more and has nothing left to write. A loop the build does not see, of
two effects for example, is stopped by a development build with the error shown there. A production build has no check
and ends in a stack overflow.

Read the value without following it, with [`untrack()`](#untrack):

```typescript
effect(() => {
  query(); // follows query
  searches(untrack(() => searches()) + 1); // writes searches without following it
});
```

---

## Ownership

A `computed()`, a `linked()` signal or an `effect()` created while a component's setup or its `onMount` runs belongs
to the component: destroying the component disposes it, so it stops following its signals. `onCleanup(fn)` called
there runs `fn` when the component is destroyed ([Components](components.md#oncleanup)); called in an effect's run,
before the next run.

```typescript
export const Clock = defineComponent(() => {
  const now = signal(Date.now());
  const id = setInterval(() => now(Date.now()), 1000);
  onCleanup(() => clearInterval(id));
  const time = computed(() => new Date(now()).toLocaleTimeString()); // disposed with the component
  return html`<time>${time()}</time>`;
});
```

Anywhere else, in an event handler or a store module, nothing owns what is created: it lives until it is disposed, and
`onCleanup()` throws in a development build, since nothing would call its function.

---

## Batch

`batch()` defers all signal notifications until the batch function completes. This prevents intermediate states from propagating to subscribers.

```typescript
import { signal, batch } from 'thane';

const first = signal('John');
const last = signal('Doe');

// Without batch: each write notifies at once, so a subscriber of `first`
// sees the old `last` value
first('Jane');
last('Smith');

// With batch: both values are set before anything is notified
batch(() => {
  first('Jane');
  last('Smith');
});
```

Key behaviors:

- Signal values are updated **immediately** inside the batch — reads see the new value right away.
- Notifications are **deferred** until the outermost batch ends. Each changed signal is then notified **once**, with its final value, in the order the signals were first set. An effect that reads several of them runs once, with the final values ([When an Effect Runs Again](#when-an-effect-runs-again)), and a `computed` over several of them notifies once.
- Batches **nest** — only the outermost batch triggers notifications.
- A `batch()` called inside a subscriber notifies its signals, and any signal the cascade set before it, before it returns. The follow-up writes their subscribers make wait, like any write inside a subscriber, until the outer notification has finished.
- A `computed` read inside the batch function returns the value its sources give it now (see [Computed Signals](#computed-signals)).

---

## Untrack

`untrack()` reads signals without registering a dependency. Use it inside `computed()` or `effect()` when you want to read a value without tracking it, and in a setup for a value that is read once on purpose (`const initial = untrack(() => count())`), which a template may then show.

```typescript
import { signal, computed, untrack } from 'thane';

const label = signal('Count');
const count = signal(0);

const display = computed(() => {
  // label() is NOT tracked — changing label won't re-evaluate this computed
  const labelText = untrack(() => label());
  // count() IS tracked — changing count will re-evaluate
  return `${labelText}: ${count()}`;
});

display(); // 'Count: 0'
count(5);
display(); // 'Count: 5'
label('Total');
display(); // still 'Count: 5' — label wasn't tracked
```

---

## Circular Dependencies

When subscribers keep setting each other's signals, each round of the cascade runs one level deeper on the call stack. In a development build (`thane dev`, `thane build` without `--prod`), a cycle that has not settled after 500 rounds stops with an error that says so, and later writes notify as usual:

```
Error: [thane] Signals keep setting each other: a subscriber's write triggers itself again, 500 cascades deep. Look for two signals (or a computed and its source) whose subscribers set each other.
```

The same holds for a `computed` whose subscriber sets the computed's own source. A production build has no check, which would cost every app bytes: there a cycle that never settles ends in a stack overflow (`RangeError: Maximum call stack size exceeded`), and the runtime's bookkeeping can be left broken, so that later writes are never notified. Treat a cycle as a bug to fix, not an error to catch. A cascade that settles, such as two signals that set each other until a limit is reached, runs to the end.

---

## Summary

| Function          | Purpose                              | Returns                           |
| :---------------- | :----------------------------------- | :-------------------------------- |
| `signal(initial)` | Create a read/write reactive value   | `Signal<T>`                       |
| `computed(fn)`    | Derived value, auto-tracked, lazy    | `ReadonlySignal<T> & { dispose }` |
| `computed(async fn)` | A value that is loaded ([Async Data](async.md)) | `AsyncComputed<T>`       |
| `linked(fn)`      | A writable signal that starts from a computation, and again when its sources change | `Signal<T> & { dispose }` |
| `action(async fn)` | A change that is saved ([Async Data](async.md#saving-a-change)) | `Action<A>`  |
| `effect(fn)`      | Side effect, auto-tracked, immediate; cleans up with `onCleanup()` | `() => void` (dispose) |
| `batch(fn)`       | Defer notifications until complete   | `void`                            |
| `untrack(fn)`     | Read signals without tracking        | `T` (return value of fn)          |
| `onCleanup(fn)`   | Run `fn` when the component or the effect run that calls it ends | `void`                |

← [Back to Docs](README.md)
