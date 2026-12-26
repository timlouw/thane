# Routing

Thane includes a built-in client-side router that is fully tree-shakable. If your app doesn't import any router symbols, the router code is completely eliminated from the bundle.

## Defining Routes

Use `defineRoutes()` from `thane/router` to declare your route map:

```typescript
import { defineRoutes } from 'thane/router';

const Routes = defineRoutes({
  '/': { component: () => import('./pages/home.js').then((m) => m.HomePage), meta: { title: 'Home' } },
  '/about': { component: () => import('./pages/about.js').then((m) => m.AboutPage), meta: { title: 'About' } },
  '/users/:id': { component: () => import('./pages/user.js').then((m) => m.UserPage), meta: { title: 'User Details' } },
  'notFound': { component: () => import('./pages/not-found.js').then((m) => m.NotFound), meta: { title: '404' } },
});

export default Routes;
```

A route that shows a page consists of:

| Property    | Type                                            | Description                                                                  |
| :---------- | :---------------------------------------------- | :--------------------------------------------------------------------------- |
| `component` | a page or a component, or a function that loads one | The route's page ([Pages](#pages), [Code Splitting](#code-splitting))    |
| `meta`      | fields \| `(route) => fields` _(optional)_      | The document head while the route is active: see [Route Heads](#route-heads) |
| `search`    | a parser for each query parameter _(optional)_  | What the page reads on `route.search`: see [Search Parameters](#search-parameters) |
| `canEnter`  | `(route) => true`, `false` or a path _(optional)_ | Whether the page may be entered: see [Redirects and Guards](#redirects-and-guards) |

A route that sends its path elsewhere has `redirectTo` alone ([Redirects and Guards](#redirects-and-guards)).

The `notFound` route is **required** — it renders when no other route matches. An `error` route is optional: it renders when a page cannot be shown (see [The Error Route](#the-error-route)). `loading` is optional too: it says what shows while a page is on its way (see [While a Page Is on Its Way](#while-a-page-is-on-its-way)). Each of the three is one for the whole app. Any other key is a path, which starts with `/`. Route patterns starting with `/:param` (root-level parameters) are refused, by the types and when `defineRoutes()` runs.

## Mounting

An app is mounted in one of three ways:

### A Component

```typescript
import { mount } from 'thane';
import { App } from './app.js';

mount(App);
```

No routing. Use this for single-page apps that don't need URL-based navigation.

### A Shell With Routes

```typescript
import { mount } from 'thane';
import { App } from './app.js';
import Routes from './routes.js';

mount(App, { routes: Routes });
```

The shell component (`App`) wraps the router. Its template has a `<router-outlet>` element, where the pages go:

```typescript
export const App = defineComponent(
  () => html`
    ${Navbar()}
    <router-outlet class="content"></router-outlet>
  `,
);
```

Page components render inside the outlet. The shell (including Navbar) persists across navigations. The outlet
is an element like any other, and it is inline until the shell styles it: give it `display: block` when it needs
a box of its own (padding, a grid area). A shell without a `<router-outlet>` uses the page's own (in
`index.html`), and when there is none either, `mount()` throws.

### The Routes Alone

```typescript
import { mount } from 'thane';
import Routes from './routes.js';

mount(Routes);
```

No shell component. Page components render directly into `document.body` (or a `target` element).

## Navigation

### Links

A plain link to one of the app's routes navigates in the app: the router takes the click, so the page is not
loaded again, and the link keeps everything a link does (open in a new tab, copy the address, a crawler
follows it).

```typescript
html`
  <a href="/">Home</a>
  <a href=${href('/users/:id', { id: user.id })}>${user.name}</a>
`;
```

The browser keeps these clicks:
- a click that a handler of the link has already taken (`@click.prevent=${…}`);
- a click with a modifier key or another mouse button (a new tab or window);
- a link with a `target` other than `_self`, a `download`, or `rel="external"`;
- a link to another site, or to a `#hash` on this page (`#` alone is the top of the page);
- a link to a path that no route has, such as a file (`/sitemap.xml`, `/report.pdf`): it loads as usual.

A link to a path that no route has is a build error, unless it is one to a file ([THANE437](lint-rules.md#thane437)):

```text
src/shell.ts:12:14 - error THANE437: No route of the app has the path `/abuot`.
  fix: Correct the path, or add its route: a link that something else than the app answers has `rel="external"`.
```

It covers what the build can read: a path that is written out, a path with a `${…}` in it, a constant, each side of a
condition. A link whose path is any text, from an API or in a list typed `string`, passes. Type it as
[`RoutePaths`](#type-safe-routes) and the list is checked where it is written.

A production build leaves the link handling out when no template, and no `index.html`, has a plain link
to a path (an `<a href>` without its own click handler); an app that has one pays about 1 KB raw, 0.4 KB
gzipped, or 0.6 KB and 0.25 KB when it calls `navigate()` as well.

### `navigate(path)`

Navigate programmatically using HTML5 History pushState:

```typescript
import { navigate } from 'thane/router';

navigate('/about');
navigate('/users/42');
```

In templates, a [link](#links) is usually the better choice; to navigate from a click on something else, bind it directly:

```typescript
html`<button @click=${navigate('/')}>Home</button>`;

// a table row that opens its user
html`<tr @click=${navigate('/users/:id', { id: user.id })}><td>${user.name}</td></tr>`;
```

`navigate()` is **type-safe**: the paths it takes are generated from your routes (see [Type-Safe Routes](#type-safe-routes) below).

### `navigate(pattern, params)` and `href()`

For a route with parameters, pass its pattern and a value for each parameter, rather than building the path
by hand. Each value is URL-encoded, and a page reads it back decoded from `route.params`. A value of `.` or `..`,
and an empty one, is refused with an error: a browser reads the first two as steps in a path, encoded or not, and
an empty one is no part of it, so the address would be another route's.

```typescript
import { href } from 'thane/router';

navigate('/users/:id', { id: user.id });

html`<a href=${href('/users/:id', { id: user.id })}>${user.name}</a>`; // a link, which the router follows
```

`href(pattern, params)` gives the path (`/users/7`) as a value: for an `href` attribute, or to keep in a
`RoutePaths` variable. Both are typed from the routes: the pattern must be one of them that has parameters or a
`search` schema, and `params` must give each of its parameters a string or a number, with any of the values its
schema declares ([Search Parameters](#search-parameters)), and nothing else.

### `navigateBack()`

Go back in browser history:

```typescript
import { navigateBack } from 'thane/router';

html`<button @click=${navigateBack}>← Back</button>`;
```

### `currentPath` and `isActive()`

`currentPath` is a read-only signal of the current pathname, and `isActive(pattern)` says whether the current path is a
route's. Both follow navigation in a template:

```typescript
import { currentPath, isActive } from 'thane/router';

html`
  <nav>
    <a href="/" class:active=${isActive('/')}>Home</a>
    <a href="/work" class:active=${isActive('/work/*')}>Our work</a>
  </nav>
  <p>You are at ${currentPath()}</p>
`;
```

`isActive()` takes a route's pattern: `isActive('/about')` is the path itself, `isActive('/users/:id')` any user's path,
and a pattern ending in `/*` the route and every path below it (`/work`, `/work/harbour`). A trailing slash on the path
does not count. Patterns are typed from the routes, like `navigate()`'s.

`currentPath()` is the path as the address bar has it: `/%C3%BCber` on the route `/über`, and `/about/` when the visit
came with the slash. `isActive()` allows for both, so a path is compared through it.

`navigate`, `navigateBack`, `currentPath` and `isActive` are imported from `thane/router`; none of them is a global.

### `markActiveLinks()`

Called once in the entry, `markActiveLinks()` marks the links to the current path with `aria-current="page"`: each time a
route's page is on screen, every `<a href>` of the document whose path is the current path gets it, and the others
lose it. One CSS rule then styles every active link, and assistive technology announces it:

```typescript
import { mount } from 'thane';
import { markActiveLinks } from 'thane/router';

markActiveLinks();
mount(App, { routes: Routes });
```

```css
nav a[aria-current='page'] {
  font-weight: bold;
}
```

It matches a link's path exactly (a trailing slash aside); for a link that is active for a whole section, use
`class:active=${isActive('/work/*')}`. An app that does not call it does not bundle it.

## Redirects and Guards

A route can send its path elsewhere with `redirectTo`, or decide with `canEnter` whether it may be entered.
Both run before the page's chunk is fetched.

```typescript
const Routes = defineRoutes({
  '/old-about': { redirectTo: '/about' },
  '/members/:id': { redirectTo: (route) => `/users/${route.params.id}` },
  '/account': { component: () => import('./pages/account.js').then((m) => m.AccountPage), canEnter: () => signedIn() || '/login' },
  '/admin': { component: () => import('./pages/admin.js').then((m) => m.AdminPage), canEnter: async () => (await session()).isAdmin },
  // …
});
```

- **`redirectTo`** is a path, or a function of the route that returns one. The redirect replaces the history
  entry, so the redirected path is not in the history and back goes past it. A redirect route has no page, head or
  guard of its own.
- **`canEnter(route)`** gets the route about to load (its `pattern`, `params`, `searchParams`) and returns:
  - `true` to enter;
  - a path to go there instead, as a redirect;
  - `false` to stay on the page on screen: the address bar shows its URL again. On the first load there is no
    page on screen, so the `notFound` route is shown.

  It may be async; a navigation started while it runs wins, as for a slow chunk. One that throws, or whose promise
  rejects (the session could not be read), lets no one in: the `error` route is shown, with `route.error`.
- Both paths are typed as `RoutePaths`: a path that is no route is a type error.
- A loop of redirects stops after 10 in a row, with an error in the console.

A production build leaves this step out of the router when no route has `canEnter` or `redirectTo` (the build
reads the route table); an app that uses them pays about 400 B raw, 150 B gzipped.

## Pages

A page is the component a route shows. One that reads its route is defined with `definePage()`, whose first
argument is the route's pattern, written as the route table writes it:

```typescript
// pages/user.ts
import { definePage, html } from 'thane';

export const UserPage = definePage('/users/:id', ({ route }) => html`<h1>User: ${route.params.id}</h1>`);
```

`route` is typed from the pattern: `route.params.id` is a string here, and `route.params.idd` is a type error.
Everything else is a component's: the template, `styles`, `onMount` and `onDestroy`, child components, and the
selector derived from the name (`user-page`). The pages of the table's `notFound`, `error` and `loading` are given
those names: ``definePage('notFound', ({ route }) => html`<p>No page at ${route.path}</p>`)``.

The router puts a page into the `<router-outlet>`, which is the page's element: `:host` in the page's stylesheet is the
outlet while the page is on screen, and there is no `<user-page>`. A component that a template calls has an element of its
own, because a template may hold many of them side by side; of pages there is one at a time.

The build holds the page and the route table to each other, as type errors:

- **The pattern is one of the app's routes.** `definePage('/usres/:id', …)` is refused when no route is written
  that way.
- **A page is mounted at its own pattern.** `'/posts/:slug': { component: UserPage }` is refused, given or
  loaded: `This page is the page of '/users/:id', and this route is '/posts/:slug'`. Two routes that show the
  same thing each have a page, and both pages call one component.
- **Only the router mounts a page.** A template does not call one, and `mount()` does not take one.

A route whose page reads nothing of the route takes a plain component, `defineComponent()`. A component has no
`route`: it is given what it needs as props, and goes into any route. The router gives a page no props, so a
component with a required prop is refused as a route's `component`, given or loaded: `The router gives a page no
props, and this component needs some`. Make it a page that reads the route, or call it from the page's template.

### Loading a Page's Data

A page that is about one thing, a user, a product, an article, loads it before it shows. `definePage()` then takes
three arguments: the pattern, the load, and the setup, which gets what the load returned as `data`:

```typescript
// pages/product.ts
import { definePage, html } from 'thane';
import { setMeta } from 'thane/router';

type Product = { name: string; summary: string };

export const ProductPage = definePage(
  '/products/:id',
  async ({ params }, signal) => {
    const response = await fetch(`/api/products/${params.id}`, { signal });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`The product could not be loaded: ${response.status}`);
    return (await response.json()) as Product;
  },
  ({ data }) => {
    setMeta({ title: data.name, description: data.summary });
    return html`<h1>${data.name}</h1><p>${data.summary}</p>`;
  },
);
```

- **The load gets the route and a signal.** The route is the one the setup reads as `route`, typed from the pattern;
  the signal is aborted when the visitor goes elsewhere before the load is done. A `fetch()` in it that is not given
  the signal is a warning ([THANE424](lint-rules.md#thane424)).
- **The page on screen stays until the load is done,** as it does while a page's code is fetched, and then the next
  one shows whole. It has no loading state to write (the router shows [a bar](#while-a-page-is-on-its-way)), the address's `#section` and a restored scroll position find
  their place, and `setMeta()` sets the head from the data as the page is set up.
- **`null` or `undefined` shows the `notFound` route,** at the address as it is. `data` is therefore never either, in
  its type as well.
- **A load that throws shows the `error` route,** with what it threw as `route.error`.
- **It runs for each navigation that mounts the page:** a new path, a new query, and back or forward to one. What a
  page should not ask for twice is kept by the function that asks, in a `Map` of its module.
- **`data` is a value, not a signal.** What changes while the page is on screen, a search, a list that is edited, is
  an [async computed](async.md) in the setup, with its loading and its failure in the template.
- **Several requests are one load:** `const [user, posts] = await Promise.all([…]); return user && { user, posts };`.

The load runs after the page's chunk has arrived, and after the route's `canEnter`, which decides whether the page may
be entered and does not load for it.

## Route Parameters

Define parameters with `:param` syntax:

```typescript
'/users/:id':     { component: () => import('./pages/user.js').then((m) => m.UserPage) },
'/posts/:postId': { component: () => import('./pages/post.js').then((m) => m.PostPage) },
```

The route's page reads them on `route.params`, typed from its pattern:

```typescript
export const UserPage = definePage('/users/:id', ({ route }) => html`<h1>User: ${route.params.id}</h1>`);
```

Parameters are decoded: `/users/ada%20lovelace` gives `id` the value `ada lovelace`. A segment that is not valid percent-encoding (`/users/100%`) is kept as written. A route's own segments are compared decoded as well: the route `/über` is matched by the address `/%C3%BCber`, which is how a browser writes it. An empty segment is no value: `/users//posts` is not an address of `/users/:id/posts`.

## Search Parameters

A route declares the query parameters its page reads in a `search` schema: each name with a parser. The page
reads the parsed values on `route.search`, typed from the schema.

```typescript
import { defineRoutes, searchFlag, searchNumber, searchOneOf, searchString } from 'thane/router';

const Routes = defineRoutes({
  '/products': {
    component: () => import('./pages/products.js').then((m) => m.ProductsPage),
    search: {
      page: searchNumber(1), // number: 1 when missing or not a number
      q: searchString(), // string | undefined
      sale: searchFlag(), // boolean: true for ?sale or ?sale=1
      sort: searchOneOf(['price', 'name'], 'name'), // 'price' | 'name'
      tags: (raw): string[] => raw?.split(',') ?? [], // any parser: typed from its return type annotation
    },
  },
  // the other routes
});

// pages/products.ts, in definePage('/products', ({ route }) => …): /products?page=2&sort=price
const { page, sort } = route.search; // 2, 'price'
```

| Helper                        | Value                                                                |
| :---------------------------- | :------------------------------------------------------------------- |
| `searchString(fallback?)`     | the value, or `fallback` when the URL has none                       |
| `searchNumber(fallback?)`     | the value as a number, or `fallback` when missing or not a number    |
| `searchFlag()`                | `true` when present, `false` when missing, `0` or `false`            |
| `searchOneOf(values, fallback?)` | one of `values`, or `fallback` for anything else                  |

A parser gets the raw value, or `undefined` when the URL has none; any function of that shape works. Without a
fallback, a helper's value may be `undefined`. `route.searchParams` still holds every query parameter, raw.

`href()` and `navigate()` take the declared values next to the path parameters and write them into the query:

```typescript
href('/products', { page: 2, sale: true }); // '/products?page=2&sale='
navigate('/users/:id', { id: user.id, tab: 'posts' }); // if /users/:id declares tab
```

A flag that is on is written as its name with no value (`sale=`), and one that is off, or a value that is
`undefined`, is left out. A value the schema does not declare is a type error. A production build leaves the parsing and the writing
out when no route has a `search` schema.

`navigate()` to another query mounts the page again. A page that changes its own query as the reader types keeps its
state and its focus when it writes the address itself, with `history.replaceState`:

```typescript
export const ProductsPage = definePage('/products', ({ route }) => {
  const text = signal(route.search.q ?? '');
  // The address follows the filter, so a reload, a shared link and "back" show the same list
  effect(() => history.replaceState(history.state, '', href('/products', { q: text() || undefined })));

  return { template: html`<input type="search" aria-label="Search" bind:value=${text} />` };
});
```

The router takes the new address for the page's own: a link to `/products` without the query opens the whole list.

## Route Context

A page's setup receives its route, `definePage('/users/:id', ({ route }) => …)`:

| Property       | Type                     | Description                                |
| :------------- | :----------------------- | :----------------------------------------- |
| `path`         | `string`                 | The path as the address has it (`/about/` when reached with the slash) |
| `pattern`      | the page's pattern       | Matched route pattern (e.g., `/users/:id`) |
| `params`       | typed from the pattern   | The route's parameters, each a string      |
| `searchParams` | `URLSearchParams`        | URL query parameters                       |
| `search`       | typed from the schema    | The route's [search parameters](#search-parameters), parsed |
| `hash`         | `string`                 | URL hash fragment                          |
| `title`        | `string`                 | The document title the route's head set. On the loading page: the one of the route that is on its way |
| `state`        | `unknown`                | History state object                       |
| `error`        | `unknown`                | On the page of the error route: what failed |

The context is captured when the route mounts. A navigation that changes the pathname or the query mounts the route again, so a fresh instance reads the new `params` and `searchParams`; a navigation that changes only the hash keeps the current instance, and `hash` is not updated on it.

A guard (`canEnter`), a redirect function and a `meta` function of the route table receive the same fields for the route that is about to load, with `params` as `Record<string, string>`.

## Route Heads

A route's `meta` sets the document head while the route is active: the title, the description, the
link-preview image, the canonical link and more. The Open Graph and Twitter tags that search engines and
link previews read are derived from them, so a route states each fact once.

```typescript
import { defineRoutes, metaName } from 'thane/router';

const Routes = defineRoutes(
  {
    '/': { component: () => import('./pages/home.js').then((m) => m.HomePage) },
    '/about': {
      component: () => import('./pages/about.js').then((m) => m.AboutPage),
      meta: { title: 'About', description: 'Who we are', image: '/og/about.png', author: 'Ada Lovelace' },
    },
    '/users/:id': {
      component: () => import('./pages/user.js').then((m) => m.UserPage),
      meta: (route) => ({ title: `User ${route.params.id}` }),
    },
    notFound: { component: () => import('./pages/404.js').then((m) => m.NotFound), meta: { title: 'Not found', robots: 'noindex' } },
  },
  {
    // The site: its address, a title template, and the default of every field
    meta: {
      siteUrl: 'https://example.com',
      title: 'Example',
      titleTemplate: '%s | Example',
      description: 'Everything about Example',
      image: '/og/default.png',
      siteName: 'Example',
      twitter: { site: '@example' },
    },
    // The app's own fields (see Custom Fields)
    customMeta: { author: metaName('author') },
  },
);
```

A route's fields override the site's one by one (the Twitter handles too). A route without a title shows the
site's `title` as it is; a route with one shows it through `titleTemplate` (`'%s | Example'`, or a function of
the title). A route with parameters can compute its fields from the route, as `/users/:id` does above.

| Field         | Type                                      | Tags                                                                       |
| :------------ | :---------------------------------------- | :------------------------------------------------------------------------- |
| `title`       | `string`                                  | `document.title`, `og:title`, `twitter:title`                              |
| `description` | `string`                                  | `<meta name="description">`, `og:description`, `twitter:description`       |
| `image`       | `string` \| `{ url, alt, width, height, type }` | `og:image` (with `:alt`, `:width`, `:height`, `:type`), `twitter:image`, `twitter:image:alt` |
| `canonical`   | `string` \| `false`                       | `<link rel="canonical">` and `og:url`; defaults to `siteUrl` and the path   |
| `robots`      | `string`                                  | `<meta name="robots">`, such as `'noindex, nofollow'`                      |
| `type`        | `string`                                  | `og:type`, `'website'` unless set                                          |
| `siteName`    | `string`                                  | `og:site_name`                                                             |
| `locale`      | `string`                                  | `og:locale`, such as `'en_ZA'`                                             |
| `twitter`     | `{ card, site, creator }`                 | `twitter:card` (`summary_large_image` when there is an image, else `summary`), `twitter:site`, `twitter:creator` |
| `jsonLd`      | `object` \| `object[]`                    | one `<script type="application/ld+json">`                                  |

The site's `meta` also takes `siteUrl` (canonical links, `og:url`, and image paths that start with `/` are
made absolute with it), `titleTemplate`, and `trailingSlash`: canonical URLs are written without a slash at the
end (`https://example.com/about`) however the page was reached, or with one when `trailingSlash` is `true`.

An app whose routes set nothing but titles gets the title alone, as before: no other tag is added.

### A head from data

A page whose head depends on the data it loads sets it with `setMeta()` in its setup, which has the data
([Loading a Page's Data](#loading-a-pages-data)). The fields go over the route's own and hold until the next route
loads:

```typescript
import { definePage, html } from 'thane';
import { setMeta } from 'thane/router';

export const ArticlePage = definePage(
  '/articles/:id',
  ({ params }, signal) => api.article(params.id, signal),
  ({ data }) => {
    setMeta({ title: data.name, description: data.summary, image: data.photo });
    return html`<h1>${data.name}</h1>`;
  },
);
```

A head that follows a signal is set in an `effect()` that reads it: `effect(() => setMeta({ title: draft() }))`.

### Custom Fields

`customMeta` declares the app's own head fields, each once. Routes, the site's `meta` and `setMeta()` then
accept them, typed:

```typescript
import { defineRoutes, linkTag, metaName, metaProperty } from 'thane/router';

defineRoutes(routes, {
  customMeta: {
    author: metaName('author'), // <meta name="author" content="…">
    fbAppId: metaProperty('fb:app_id'), // <meta property="fb:app_id" content="…">
    feed: linkTag('alternate', { type: 'application/rss+xml' }), // <link rel="alternate" type="…" href="…">
    // anything else: a function from the value to the tags it stands for
    hreflang: (langs: Record<string, string>) =>
      Object.entries(langs).map(([hreflang, href]) => ({ link: { rel: 'alternate', hreflang, href } })),
  },
});
```

A route then gives them next to the built-in fields:

```typescript
meta: { title: 'About', author: 'Ada Lovelace', hreflang: { af: '/af/about', en: '/about' } },
```

A helper field takes a string. A function field takes what its parameter's type says, and returns one tag or
several (`{ meta: { … } }`, `{ link: { … } }` or `{ script: { type, text } }`), or nothing. `setMeta()` knows the
custom fields through the generated route types; a function's parameter type must be one the generated file can
name (a built-in type, an imported one, or one the routes file exports), or `setMeta()` takes that field as
`unknown`.

### How the head is written

- **In the browser**, on every navigation, the router updates each tag in place: a tag is the same tag on the
  next page when its kind and every attribute but its value match (`meta[name="description"]`,
  `link[rel="alternate"][hreflang="af"]`). A tag with that key in `index.html` is taken over, never duplicated.
  A tag the previous page had and this one does not is removed.
- **In a production build**, every route without parameters also gets its own page, `about/index.html` for
  `/about`, with its head already written, for crawlers and link-preview bots that do not run JavaScript. The
  root `index.html` gets the head of `/`. The build reads the values from the source: literals, template
  strings, objects and arrays, and what a `const` holds, in the routes file or imported from the project. A meta
  function, and a custom field defined by a function, are applied in the browser only (`--verbose` lists them).
  Hosts serve `about/index.html` for `/about`, and many redirect `/about` to `/about/`; the router matches a
  path with a trailing slash to its route, and `thane serve --prod` serves the page for both.
- **With `--prerender`**, each of those pages also holds the content the app shows on its route, and the styles
  that content needs: see [Prerendering](cli.md#prerendering).
- **Size.** The head renderer is about 1 KB gzipped. A production build leaves it out when the routes use no
  field but `title` and nothing calls `setMeta()`.

## Code Splitting

Use dynamic `import()` for lazy-loaded route components. Each page becomes a separate chunk:

```typescript
const Routes = defineRoutes({
  '/': { component: () => import('./pages/home.js').then((m) => m.HomePage) },
  '/settings': { component: () => import('./pages/settings.js').then((m) => m.SettingsPage) },
  'notFound': { component: () => import('./pages/404.js').then((m) => m.NotFound) },
});
```

A loader picks the page from its module by the name it is exported under: `.then((m) => m.HomePage)`. That is the
one form. A loader that gives the module itself, `() => import('./pages/home.js')`, is a type error whose message
shows it, and a page has no default export ([THANE409](lint-rules.md#thane409)).

For eager loading (bundled with the main chunk), pass the page or the component directly:

```typescript
import { HomePage } from './pages/home.js';

const Routes = defineRoutes({
  '/': { component: HomePage },
  // ...
});
```

### A page names its route's scripts

A page that is split into chunks is fetched in steps: the HTML names the entry, the entry imports its chunks,
and only when it runs does the router ask for the route's file, which imports chunks of its own. Each step is a
round trip. A production build takes the steps out: every page it writes lists the files its route needs before
it can draw, ahead of the entry's `<script>`, and the browser fetches them all at once:

```html
<link rel="modulepreload" href="/about-75tj0c7h.js">
<link rel="modulepreload" href="/main-wnf35gm1.js">
<script type="module" src="/main-4mxt9xdw.js"></script>
```

- **What is listed:** the files the entry imports, then the file of the route's `component: () => import('./x.js')`
  and the files that one imports, each once (above, a chunk that the entry shares with its pages: it has the entry's name and
  a hash of its own). A file that the app loads with an `import()` of its own is not listed: it is fetched when
  the code asks for it, as before.
- **Which pages:** each route's own page (`about/index.html`, see
  [How the head is written](#how-the-head-is-written)) lists its route's files, and the root `index.html` those
  of `/`. A host also serves the root page for an address that has no page of its own, a route with parameters
  such as `/users/7`: that visit fetches the files of `/` as well as those of its route.
- **What the build reads:** the `import('…')` of the route's `component`, written there or in a `const` that it names
  (`component: loadAbout`).
- An app of one file has nothing to list, and its page is the one it was. A development build writes no links.

On a site of 14 pages, with a request taking 150 ms and the processor slowed four times, a route's largest paint
came 0.5 s earlier (1.26 s to 0.74 s on the home page), and 1.7 s earlier at 562.5 ms a request, for 0.2 to 0.4 KB
a page.

### What happens while a page loads

The URL and `currentPath()` change as soon as a navigation starts, so an active link updates at once. The page on screen stays mounted until the next page's component has arrived; the two are then swapped, and the scroll position is set, in a single step. The outlet is never painted empty, whether the chunk takes two seconds or is already cached.

- **A newer navigation cancels an older one.** If the user clicks another link while a chunk is still loading, only the latest page mounts; the overtaken one never appears.
- **Going back to the page on screen keeps it.** If the user returns (back button, or the same link) before the next page has arrived, the load is cancelled and the current page is not re-created, so its state survives.
- **A page's own data is waited for as its chunk is**, when it [loads it](#loading-a-pages-data): the page on screen stays, and a newer navigation aborts the load.
- **A chunk that fails to load**, a load of a page's data that throws, a loader that gives no page, a guard or a `meta` function that throws, or a page component that throws while it mounts, is reported with `console.error`, and the error route is shown in its place (the outlet is left empty without one). The router stays usable and other pages still load. Browsers remember a failed module import for the life of the document, so that one page needs a reload to recover.

### While a Page Is on Its Way

In an app with a page that [loads its data](#loading-a-pages-data), a page that takes more than 200 ms to arrive, its
code or its data, has a thin bar along the top of the screen until it is there. The build sees whether a page loads
data, and an app without one has no bar, nor its code. `loading`, next to `notFound`, says how the bar looks, and asks
for it where no page loads data (`loading: {}` is the bar as it is):

```typescript
// routes.ts, next to notFound
loading: { color: 'tomato', height: '4px', label: 'Loading the page', delay: 300 },
```

| Property | Without it                | What it is                                                            |
| :------- | :------------------------ | :-------------------------------------------------------------------- |
| `color`  | the colour of the text    | Any CSS colour, `'var(--brand)'` too                                  |
| `height` | `'3px'`                   | Any CSS length                                                        |
| `label`  | `'Loading'`               | What a screen reader calls the bar                                    |
| `delay`  | `200`                     | How long the page may take before anything shows, in milliseconds     |

`loading: false` shows nothing. A page of the app's own takes the place of the bar:

```typescript
// routes.ts, next to notFound
loading: { component: LoadingPage },
```

```typescript
// pages/loading.ts
import { css, definePage, html, when } from 'thane';

export const LoadingPage = definePage('loading', ({ route }) => ({
  template: html`
    <p>Loading ${route.title}</p>
    ${when(route.pattern === '/orders/:id', html`<p>Order ${route.params.id} is on its way</p>`)}
  `,
  styles: css`
    :host {
      padding: 1rem;
      border: 0;
      border-radius: 8px;
    }
  `,
}));
```

- **`route` is the route that is on its way:** its `pattern`, `params`, `path` and search values, and as `title` the one
  its `meta` gives. So one page says something else for each route, or the same for all of them.
- **It shows over the page on screen, which stays as it is under it.** Going back before the next page is there finds
  what was typed, the state and the scroll position. It is over everything else, whatever `z-index` the app uses.
- **How much it covers is its CSS.** It is a box in the middle of the screen until `:host` says otherwise, and the page
  around it takes clicks. The whole screen, with the page showing through:

```css
:host {
  width: auto;
  height: auto;
  margin: 0;
  border: 0;
  background: rgb(255 255 255 / 80%); /* or a colour that hides the page */
}
```

- **It is given itself, not a function that loads it:** it has to be there before the page it stands in for. It loads no
  data of its own.
- **A fast page shows none of it.** One that is on screen when a newer navigation starts goes on for that one, with its
  `route`.

`notFound` and `error` are one page for the app in the same way, and read the route the same way: `route.path` is the
address that was asked for, and `isActive('/shop/*')` tells whether it is in a part of the site.

The bar is 0.5 KB in gzip, a page of the app's own 0.3 KB and its own size, and an app that shows neither has none of
their code.

### The Error Route

An `error` route next to `notFound` is shown when a page's chunk fails to load (the network dropped, a deploy replaced the chunk), when its loader gives no page (the module itself, or a name the module does not export, written in plain JavaScript or behind a cast), when its guard, its `meta` function or a value of its `search` throws, or when its component throws while mounting. The URL stays the failed page's; the error route's head applies, and its page receives what failed as `route.error`:

```typescript
// routes.ts, next to notFound
error: { component: () => import('./pages/error.js').then((m) => m.ErrorPage), meta: { title: 'Something went wrong' } },
```

```typescript
// pages/error.ts
export const ErrorPage = definePage('error', ({ route }) => {
  const message = route.error instanceof Error ? route.error.message : String(route.error);
  return html`<p>${message}</p><button @click=${location.reload()}>Reload</button>`;
});
```

A reload is the way back from a failed chunk, because the browser keeps the failed import. `error` is not a path: `navigate('error')` is a type error, and a build writes no page for it.

## Scroll Restoration

The router manages scroll position automatically:

- **On navigate:** Scrolls to top (0, 0), or to the section the address names: `<a href="/docs#install">` ends at the
  element with the id `install`, when the page has it as it mounts
- **On a first visit:** Scrolls to the section the address names, also when the page is loaded lazily and arrives after
  the document. Without one, the browser decides
- **On back/forward:** Restores the saved scroll position, also from a section of the page to where the reader was

The position is saved when the scrolling pauses and before each navigation, not while the page scrolls: a browser
limits how often a page writes to its history.

### Configuration

```typescript
mount(App, {
  routes: Routes,
  scrollRestoration: {
    resetOnNavigate: true, // scroll to top on navigate() — default: true
    restoreOnBackForward: true, // restore position on back/forward — default: true
    behavior: 'auto', // 'auto' | 'instant' | 'smooth' — default: 'auto'
    top: 0, // reset top offset — default: 0
    left: 0, // reset left offset — default: 0
  },
});
```

Disable scroll restoration entirely:

```typescript
mount(App, { routes: Routes, scrollRestoration: false });
```

`scrollRestoration` and `transition` are the router's options: `mount()` takes them with `routes`, or with the
routes mounted alone (`mount(Routes, { transition: viewTransition })`). On a component without routes they are a
type error, since nothing would read them.

## Route Transitions

The router swaps one page for the next in one step. `viewTransition` makes the change a
[view transition](https://developer.mozilla.org/docs/Web/API/View_Transition_API) of the browser's:

```typescript
import { mount } from 'thane';
import { viewTransition } from 'thane/router';
import { App } from './app.js';
import Routes from './routes.js';

mount(App, { routes: Routes, transition: viewTransition });
```

The browser takes a picture of the page on screen, the router swaps the pages, and the browser animates from
the picture to the new page. Without any CSS that is a cross-fade of a quarter of a second. The app's CSS says
the rest:

```css
/* How long the pages fade */
::view-transition-old(root),
::view-transition-new(root) {
  animation-duration: 150ms;
}

/* An element that each page has moves from its place on the one to its place on the other */
.page-title {
  view-transition-name: page-title;
}

/* No animation for a visitor who has asked for less motion */
@media (prefers-reduced-motion: reduce) {
  ::view-transition-group(*),
  ::view-transition-old(*),
  ::view-transition-new(*) {
    animation: none !important;
  }
}
```

The `::view-transition` rules belong to the document, not to a component: write them in the page's stylesheet or
with `registerGlobalStyles()`. A component's scoped styles do not reach them. A `view-transition-name` is a
property of an element, and goes wherever that element is styled; one name is on one element of a page at a time.

What the router does with it:

- **The first page of a visit is shown at once.** There is no page to change from.
- **Every later change of page is a transition:** a link, `navigate()`, back and forward. A redirect or a guard
  is decided first, and a lazy page is loaded first, with the current page on screen as
  [without transitions](#what-happens-while-a-page-loads). The transition starts when the next page is ready to
  mount.
- **The whole change is in the transition:** the route's head, the page, and the scroll position, so the new page
  is animated in at the position it will have.
- **A navigation made during a transition takes its place.** The browser ends the one that is running and starts
  the next.
- **A browser without view transitions swaps the pages at once,** as an app without the option does. Chrome and
  Edge have them from 111, Safari from 18 and Firefox from 144.

While a transition animates, the browser shows its pictures over the page, and a click goes to them and not to
the page under them. Keep a transition short.

An app that does not import `viewTransition` has none of this in its production build.

## Type-Safe Routes

Thane generates type definitions for your routes automatically. After running `thane dev`, `thane build`, `thane serve`, `thane check` or `thane types`, the `.thane/types/router/` directory contains generated `.d.ts` files that:

1. Make `navigate()` autocomplete valid paths
2. Reject invalid paths at compile time
3. Type the patterns and parameters of `href()` and `navigate(pattern, params)`
4. Hold each page's pattern to the app's routes, and type its `route.search`
5. Find the links of the app's templates that no route answers ([THANE437](lint-rules.md#thane437))

A page's `route.params` needs no generated file: it is typed from the pattern `definePage()` is given.

The types are generated at the start of every build and every `thane check`, and by `thane types`, from your `defineRoutes()` call. The parts of the table may be written elsewhere: a path that is a constant (`[PATHS.about]: { … }`), a route in a `const`, the routes of another file (`...adminRoutes`). A table with routes that only the running code knows (`...makeRoutes()`) has no types: any path passes, and no link is judged. A project with several route tables, such as two apps that share one `tsconfig.json`, gets one entry per table, keyed by its file: `navigate()` accepts the paths of all of them. A `tsconfig.json` that extends `thane/tsconfig.json` includes `.thane/types`, so your editor sees them (see [Getting Started](getting-started.md#installation)).

To type a variable or prop that holds a navigation target, use `RoutePaths`:

```typescript
import type { RoutePaths } from 'thane';
import { navigate } from 'thane/router';

const backTo: RoutePaths = '/my-cart';
navigate(backTo);
```

## Full Example — E-Commerce Shell

```typescript
// routes.ts: pages loaded when their route is first visited
import { defineRoutes } from 'thane/router';

export default defineRoutes({
  '/': { component: () => import('./pages/Products/Products.js').then((m) => m.ProductsPage), meta: { title: 'Products' } },
  '/my-cart': { component: () => import('./pages/Cart/Cart.js').then((m) => m.CartPage), meta: { title: 'My Cart' } },
  '/product-details/:productID': {
    component: () => import('./pages/ProductDetails/ProductDetails.js').then((m) => m.ProductDetailsPage),
    meta: { title: 'Product Details' },
  },
  'notFound': { component: () => import('./pages/NotFound/NotFound.js').then((m) => m.NotFound), meta: { title: 'Not Found' } },
});

// main.ts
import { mount } from 'thane';
import { App } from './app.js';
import Routes from './routes.js';

mount(App, { routes: Routes });

// app.ts — shell component
export const App = defineComponent(() => ({
  template: html`
    ${Navbar()}
    <router-outlet class="content"></router-outlet>
  `,
  styles: appStyles,
}));
```

← [Back to Docs](README.md)
