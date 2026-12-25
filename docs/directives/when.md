# when — Conditional Rendering

`when()` shows a template while a condition is truthy, and another one, or nothing, while it is not:

```typescript
// A template while the condition is truthy
html`${when(open(), html`<p>Open</p>`)}`;

// And another while it is not
html`${when(open(), html`<p>Open</p>`, html`<p>Closed</p>`)}`;

// Narrowing: the branch is a function of the condition's value, typed without null and the other falsy types
html`${when(user(), (u) => html`<p>${u.name}</p>`)}`;

// An async computed, given itself: what it loaded, and what shows until then and when it fails
html`${when(profile, (p) => html`<p>${p.name}</p>`, { loading: html`<p>Loading…</p>`, failed: html`<p>Failed</p>` })}`;
```

Hidden content is not in the DOM: its nodes are removed and its bindings disposed. Showing it again creates
its nodes anew, from the branch's markup, and binds them to the current signal values.

## Showing and Hiding

```typescript
import { defineComponent, signal, html, when } from 'thane';

export const Toggle = defineComponent(() => {
  const show = signal(true);
  return html`
    <button @click=${show(!show())}>Toggle</button>
    ${when(show(), html`<p>Now you see me</p>`)}
  `;
});
```

While `show()` is `false`, the `<p>` is not in the DOM; two empty comments mark where it goes. When `show()`
becomes `true`, a new `<p>` is created between them.

## Two Branches

```typescript
export const LoginStatus = defineComponent(() => {
  const isLoggedIn = signal(false);
  return html`
    ${when(
      isLoggedIn(),
      html`<p>Welcome back! <button @click=${isLoggedIn(false)}>Log out</button></p>`,
      html`<p>Please <button @click=${isLoggedIn(true)}>log in</button></p>`,
    )}
  `;
});
```

The second argument shows while the condition is truthy, the third while it is not. Without a third argument
nothing shows while it is not. Only the branch on screen is in the DOM, and only it has live bindings.

A branch is an `html` template, a fragment (a `const` holding one, or one another module exports), a child
component call, `when(open(), Dialog({ title }))`, or another `when()` ([One of Several](#one-of-several)). It
may hold any number of nodes, text included:

```typescript
html`
  ${when(
    isLoggedIn(),
    html`<h2>Welcome back, ${name()}</h2>
      <button @click=${logout}>Log out</button>`,
    html`Please log in to continue.`,
  )}
`;
```

When the condition changes, every node of the old branch goes, rows and child components at its top level
included, and every node of the new one comes in.

JavaScript's own operators do not choose between templates: ``${open() ? html`…` : html`…`}`` and
``${open() && html`…`}`` are build errors (THANE404), and the message is the `when()` to write. A ternary of
text is a value, and stays one: `${open() ? 'Open' : 'Closed'}` is a text binding.

## One of Several

A branch can be another `when()`, which makes a chain: the first condition that is truthy shows its template, and
the last template shows when none is.

```typescript
html`
  ${when(
    status() === 'sent',
    html`<p>Sent</p>`,
    when(status() === 'sending', html`<p>Sending…</p>`, html`<button @click=${send}>Send</button>`),
  )}
`;
```

The build reads a `when()` in a branch as a template that holds it, so a chain costs what the nested conditionals
cost and nothing more. Writing that template yourself, `` when(a(), A, html`${when(b(), B, C)}`) ``, is a build
error (THANE014) whose fix is the `when()` itself: a chain is written one way. A template that holds anything
beside the `when()` is a template like any other, and so is a fragment given by its name.

## Narrowing

The then-branch can be a function of the condition's value. It receives the value typed without `null`,
`undefined` and the other falsy types, so a branch about a value that may be missing reads it directly:

```typescript
const user = signal<User | null>(null);

html`
  ${when(
    user(),
    (u) => html`<h2>${u.name}</h2>
      <button @click=${greet(u)}>Greet</button>
      ${Avatar({ url: u.avatarUrl })}`,
    html`<p>Signed out</p>`,
  )}
`;
```

The function is not called at run time: the compiler reads its body as the branch, with each use of the
parameter replaced by the condition, `user()`. Each binding of the branch therefore follows the condition's
signals, and a handler reads the value when it runs. The condition is evaluated once for each use, so keep it a
signal read or a short expression of one; give a long one a `computed()`.

The function's body is a template, or a `when()` that goes on from the value:
`` when(user(), (u) => when(u.admin, html`<b>Admin</b>`, html`<i>Member</i>`)) ``. A branch that reads nothing of
the value is the template itself: a function that takes no parameter, `` () => html`…` ``, is a build error
(THANE014). When all such a branch holds is another `when()`, that `when()` is the branch:
`` when(cart, when(lines().length > 0, html`…`, html`<p>Empty</p>`), { loading: html`…` }) ``.

A signal that may be missing is a condition too: for `const found = products().find((p) => p().id === id)`, a
`Signal<Product> | undefined`, the branch reads the signal while there is one, and follows it:

```typescript
html`${when(found, (product) => html`<h1>${product().title}</h1>`, html`<p>No such product</p>`)}`;
```

Its bindings subscribe to the signal when the branch shows, so they never subscribe to one that is not there. Read
as `found?.()` in a binding instead, it is a build error (THANE018): that binding would subscribe as the component
mounts. A prop that may not be passed is shown the same way, ``when(props.label, (label) => html`…`)``, and
`props.label?.()` in a binding is the same error. A signal that is always there is still not a condition:
`when(open, …)` is a build error (THANE414); `when(open(), …)` is meant.

The function takes one parameter, a name, and its body is an `html` template (``(u) => html`…` ``) or a
`when()`; anything else is a build error (THANE014). In a `repeat()` row the condition can read the row's item:
``when(row.owner, (owner) => html`<b>${owner.name}</b>`)``.

## An Async Computed

An [async computed](../api-reference.md#async-computeds) is shown by its state. `when()` is given the computed
itself, not its value, then what to show once a value has loaded, and the templates for the two states that have
no value to show:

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
    ${when(user, (u) => html`<h1 class:stale=${user.loading()}>${u.name}</h1>`, {
      loading: html`<p>Loading…</p>`,
      failed: html`<p>${user.error()?.message} <button @click=${user.reload()}>Try again</button></p>`,
    })}
  `;
});
```

One of the three shows at a time:

| What shows          | While                                                                                                                              |
| :------------------ | :--------------------------------------------------------------------------------------------------------------------------------- |
| `loading`           | No run has given a value yet, and the latest run has not failed                                                                    |
| The second argument | A run has given a value, and the latest run has not failed (also while it loads again), or failed reading the same thing again     |
| `failed`            | The latest run has failed, and nothing that loaded answers what it asked: a first load, or one a changed signal asked for          |

- **Whether a value has loaded comes from the run, not from the value.** A computed that loads `null`, `0` or
  `''` shows the second argument with that value, and not `loading`.
- **What loaded stays on screen through a reload.** While the computed loads again, the same elements show the
  value they have until the next one is in. `loading()` is `true` meanwhile, which is how the example dims the
  heading. After a failure, a reload shows what loaded before again while it runs. A first load that fails has no
  value: a reload after it shows `loading`.
- **And when reading the same thing again fails.** `user.reload()`, and the reload that follows an action's
  `user.optimistic()`, ask for what is on screen once more. When that fails, what loaded is still the latest
  answer there is: it stays, `failed` does not show, and `user.error()` is what the read threw until the next
  run. The page says so by reading `user.error()` outside the `failed` template, and the build asks for that
  where a computed is read again ([THANE420](../lint-rules.md#thane420)). A run that a changed signal asked for
  is another matter: what loaded answers something else (the user before, in the example), and when that run
  fails `failed` takes its place.
- **A function as the second argument receives what the computed loaded,** as the narrowing function receives
  its condition's value. In it `u` is a `User`, where `user()` is a `User | undefined` anywhere else; the
  computed's `loading()`, `error()` and `reload()` are read from the computed itself, `user.loading()`. Like the
  narrowing function, it is not called at run time: the compiler reads its body as the template, with each use
  of the parameter replaced by a read of the computed. A template works as well, and reads `user()` as any
  other template does.
- **Either option can be left out, and shows nothing then.** Each is an `html` template, a fragment or a child
  component call, as a branch is; `{ loading }` names a fragment ``const loading = html`…` ``. A `when()` without a
  `failed` template shows nothing while the latest run has failed, so the build asks that something else shows
  the failure then, by reading the computed's `error()` ([THANE420](../lint-rules.md#thane420)).

**Loading on every run.** Where the page has to say that it is loading each time, and not only the first, the
computed's `when()` is the else-branch of a condition on `loading()`:

```typescript
html`
  ${when(
    user.loading(),
    html`<p>Loading…</p>`,
    when(user, (u) => html`<h1>${u.name}</h1>`, {
      failed: html`<p>${user.error()?.message} <button @click=${user.reload()}>Try again</button></p>`,
    }),
  )}
`;
```

While a run is in flight this shows `Loading…` and nothing else, and when it has ended, the value or the failure.
Nothing of the computed was on screen through the run, so a reload that fails has nothing to leave there: in a
branch that the computed's own `loading()` takes off the page on every run, `failed` shows for every failure. A
condition that is `true` on the first run only, `user.loading() && !user()`, takes nothing off, and what has loaded
stays through a reload that fails.

**Saying that a reload failed.** A page with a refresh button, or with a change that is saved, reads the
computed again, and shows a failure of that beside what it keeps on screen:

```typescript
html`
  ${when(user, (u) => html`<h1>${u.name}</h1>`, {
    loading: html`<p>Loading…</p>`,
    failed: html`<p>No user <button @click=${user.reload()}>Try again</button></p>`,
  })}
  <button @click=${user.reload()}>Refresh</button>
  ${when(user.error(), (error) => html`<p>${error.message}</p>`)}
`;
```

A refresh that fails leaves the heading and shows the message; a first load that fails shows `No user` and the
message. `user.error()` is the failure of the latest run, whichever it was.

**What loaded kept whatever was asked for after it.** A condition on the value keeps it through every failure,
that of a run a changed signal asked for too, and the failure and the first load are its else-branch:

```typescript
html`
  ${when(
    user(),
    (u) => html`<h1>${u.name}</h1>`,
    when(
      user.error(),
      (error) => html`<p>${error.message} <button @click=${user.reload()}>Try again</button></p>`,
      html`<p>Loading…</p>`,
    ),
  )}
  ${when(user() && user.error(), (error) => html`<p>Not refreshed: ${error.message}</p>`)}
`;
```

The value stays through a run that fails, so the heading stays, with the user that loaded last under whatever id is
asked for now; a first load that fails has no value, and shows the failure. This is a condition on the value, read
for its truthiness: for a computed that can load `0`, `''` or `false`, the condition is `user() !== undefined`, and
the branch a template that reads `user()`.

The computed can be a store's, a member of an object, a prop (`when(props.user, …)`) or a row's
(`when(row.user, …)`): whatever has the type `AsyncComputed`. Given its value, `when(user(), …)` is a conditional
on that value, and has no options. An async computed that may be missing, an `AsyncComputed<User> | undefined`, is
a condition as any signal that may be missing is ([Narrowing](#narrowing)): `when(found, (u) => …)` shows the
branch while there is one, and a `when()` in that branch shows its state.

What is wrong with the form is a build error (THANE014): options given with a condition, a third argument that is
not the options written in the call, an option other than `loading` and `failed`, and a template that is not one.

## Conditions

A condition is any expression; it is read for its truthiness, as in JavaScript:

```typescript
html`
  ${when(count() > 0, html`<div>Count is positive</div>`)}
  ${when(items().length === 0, html`<div>No items</div>`)}
  ${when(!editing() && draft() !== '', html`<p>Unsaved changes</p>`)}
`;
```

Pass the value, not the signal: `when(open(), …)`. A signal is a function, which is always truthy and never
changes, so `when(open, …)` is a build error ([THANE414](../lint-rules.md#thane414)). The one signal `when()` is given itself is an
[async computed](#an-async-computed).

## How It Works

1. At **build time**, the compiler compiles each branch as a template of its own, and puts comment anchors in
   its place: two around a `when()` with one branch, three between two branches, and two around each state of an
   async computed's.
2. At **runtime**, the binding code subscribes to the signals the condition reads.
3. When the condition changes, the content of the branch that hides is removed and its subscriptions disposed;
   the branch that shows is created between its anchors, from its markup, and bound.

The compiler pre-renders the branch the signals' initial values select into the static template. When the
condition cannot be evaluated at build time (it reads a plain local variable, not a signal), nothing is
pre-rendered and the runtime decides at mount. The states of an async computed are decided at mount too: the
compiler writes each as a conditional over the computed's `loading()` and `error()`.

A `when()` goes in content, around what it shows. In an element's tag, `<p ${when(open())}>`, it is a build error
(THANE016), and the message is the line to write. A `when()` with only a condition, more than three arguments,
or a branch that is not a template is a build error too (THANE014), and so is what is wrong with the form for an
[async computed](#an-async-computed).

A `repeat()` row is one element, so a row cannot be only a `when()` (THANE007): filter the list instead, or put
the `when()` inside the row's element.

## Lifecycle

When `when()` hides a child component, the component is destroyed: its `onDestroy` and `onCleanup()` functions run.
When shown again, it mounts as a new instance:

```typescript
export const Timer = defineComponent(() => {
  const elapsed = signal(0);
  return {
    template: html`<p>Elapsed: ${elapsed()}s</p>`,
    onMount: () => {
      const id = setInterval(() => elapsed(elapsed() + 1), 1000);
      onCleanup(() => clearInterval(id));
    },
  };
});

export const Parent = defineComponent(() => {
  const showTimer = signal(true);
  return html`
    <button @click=${showTimer(!showTimer())}>Toggle Timer</button>
    ${when(showTimer(), Timer())}
  `;
});
```

Hiding the timer stops the interval. Showing it again starts a new interval from zero.

## Nesting

A branch can hold anything a template can: text, attribute and style bindings, event handlers, child
components, and other directives. A `when()` can in turn be inside `repeat()` rows and other `when()` branches,
at any depth:

```typescript
html`
  ${when(
    isLoggedIn(),
    html`
      <div>
        <p>Welcome back!</p>
        <button @click=${logout}>Log out</button>
        ${when(hasNotifications(), html`<ul>${repeat(notifications(), (n) => html`<li>${n.text}</li>`)}</ul>`)}
      </div>
    `,
  )}
`;
```

## Complex Example — Cart Page

Shortened from the [e-commerce app](../examples/e-commerce-app.md)'s cart:

```typescript
html`
  <div class="cartContainer">
    ${when(
      cartCount() === 0,
      html`<p>Your cart is empty. <a href="/">Select some items first.</a></p>`,
      html`
        <ul class="cartList">
          ${repeat(
            cartProducts(),
            (product) => html`
              <li class="cartItem">
                <h3>${product().title}</h3>
                <p>Price: R${(product().price * product().cartCount).toFixed(2)}</p>
                <button @click=${removeFromCart(product().id)}>Remove</button>
              </li>
            `,
            { key: (product) => product().id },
          )}
        </ul>
        <h2>Total: R${totalPrice()}</h2>
      `,
    )}
  </div>
`;
```

When the cart becomes empty, the whole list and the total go, and the empty message comes in.

← [Back to Directives](README.md) · [Back to Docs](../README.md)
