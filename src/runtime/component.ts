/**
 * Component implementation — defineComponent API.
 * Uses native DOM (no Shadow DOM). Scoped styles via adoptedStyleSheets.
 */

import { __endAll, __guarded, __owning, type Cleanups, type Owner } from './signal.js';
import type { PagePattern, RouteContext, UntypedRouteContext } from './router.js';
import type { Fragment } from './markers.js';
import type { Scope } from './css-scope.js';
import { hotRegister, hotRuntime, hotStyles } from './hot.js';
import { keepText, pageContent, takeOver } from './prerendered.js';

/** False in a production build, which leaves the development server's hot swapping out */
declare const __THANE_DEV__: boolean | undefined;
/**
 * True in a production build with `--prerender`, whose pages come with the app's content (see prerendered.ts);
 * false in any other production build, which leaves what takes such a page over out. Off everywhere else: a
 * development build reads a name nothing sets.
 */
declare const __THANE_PRERENDER__: boolean | undefined;
import type { ComponentRoot } from './types.js';

// ============================================================================
// Types
// ============================================================================

type ComponentProps = Record<string, any>;
/**
 * A component, as a template calls it: `${Card({ title })}`. A component whose props are all optional (or that
 * has none) can be called without them: `${Nav()}`.
 */
export type Component<T> = {} extends T ? (props?: T) => Fragment : (props: T) => Fragment;

/**
 * What a component's setup receives: its host element and its props. A page's setup receives its route,
 * `definePage('/users/:id', ({ route }) => …)`.
 */
export interface ComponentContext<P = {}> {
  /** The host element containing component content */
  root: ComponentRoot;
  /**
   * The props the parent passed (typed via the generic). A prop the parent wrote over a signal,
   * `Label({ text: count() > 5 ? 'big' : 'small' })`, gives the value as it is now each time it is read, and what
   * reads it in the template (`${props.text}`), in a `computed()`, a `linked()` or an `effect()` follows it. A
   * setup that reads it into a variable keeps the value it had then.
   */
  props: Readonly<P>;
}

/** What a page's setup receives: its host element, and the route it is shown for. */
export interface PageContext<Pattern extends string = string> {
  /** The host element containing the page's content */
  root: ComponentRoot;
  /**
   * The route the page is shown for. Its `params` are typed from the page's pattern (`'/users/:id'` gives
   * `route.params.id`), and its `search` values from the route's `search` schema. A page is mounted again for
   * each navigation that changes its path or its query, so what a setup reads here is the route's for as long as
   * the page lives. A navigation that changes the hash alone keeps the page, and `route.hash` as it was.
   */
  route: RouteContext<Pattern>;
}

/**
 * What the setup of a page that loads its data receives: a page's context, and what the load returned. A load that
 * returns null or undefined shows the `notFound` route instead, so a setup never receives either.
 */
export interface LoadedPageContext<Pattern extends string, Data> extends PageContext<Pattern> {
  /** What the page's load returned, loaded again for each navigation that mounts the page */
  data: NonNullable<Data>;
}

declare const pageOf: unique symbol;

/**
 * A page, as a route table takes it: `'/users/:id': { component: UserPage }`. It is mounted by the router and
 * nowhere else: a template does not call it, and `mount()` does not take it.
 */
export interface Page<Pattern extends string = string> {
  readonly [pageOf]: Pattern;
}

/**
 * Object returned from a defineComponent setup function. A hook is any function: an arrow, a method or a reference.
 */
export type ComponentReturnType = {
  /** HTML template (html tagged template literal) */
  template?: Fragment;
  /** Scoped styles (css tagged template literal) */
  styles?: string;
} & {
  /** Called after template is in the DOM and bindings are initialized */
  onMount?: (() => void) | undefined;
  /** Called when the component is removed from the DOM */
  onDestroy?: (() => void) | undefined;
};

/** @internal */
interface InternalComponentResult extends ComponentReturnType {
  /**
   * Compiler-injected binding initializer (short name for bundle size). It receives the elements
   * of the template it binds, in document order, taken from the clone before it is inserted, and
   * adds what ends with the component to `cleanups`.
   */
  __b?: (ctx: ComponentContext, elements: NodeListOf<Element>, cleanups: Cleanups) => void;
}

/** A component's setup: its template, styles and hooks, or its template alone (`() => html`…``) */
type SetupFunction<P = {}> = (ctx: ComponentContext<P>) => ComponentReturnType | Fragment;

/**
 * @internal — What a registered setup is called with: a component's context and a page's are one object. The
 * route is the router's, given to the page it mounts; a component has none.
 */
type SetupContext = ComponentContext<any> & { route: UntypedRouteContext | undefined };

/** @internal — A component: `__f` makes an instance in `target`, and gives the function that destroys it. */
export interface ComponentRef {
  __f: (target: HTMLElement, props?: any, route?: UntypedRouteContext) => () => void;
  /** What loads a page's data: the router calls it before the page mounts, and puts what it gives on the route */
  __l?: PageLoad;
}

type PageLoad = (route: UntypedRouteContext, signal: AbortSignal) => unknown;

/** @internal — A `<template>` holding `markup`: every compiled template (component, list row, empty list) is one. */
export const __T = (markup: string): HTMLTemplateElement => {
  const t = document.createElement('template');
  t.innerHTML = markup;
  return t;
};

// ============================================================================
// Style Management
// ============================================================================

/** What has been added to the page: the host classes of the components with styles, and the texts of the global styles */
const _adopted = new Set<string>();

/**
 * Adds a component's stylesheet to the page (`adoptedStyleSheets`), once: with the component's first instance, as the
 * compiler puts the call where the setup returns `styles`. A production build scopes the text itself; `scope` is for
 * a text it does not know whole. A global stylesheet has its own text as the key.
 * @internal
 */
export const __styles = (key: string, cssText: string | undefined, scope?: Scope): void => {
  if (!cssText) return;
  // A page the development server serves replaces a component's sheet when its file changes
  if ((typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) && hotRuntime()) {
    hotStyles(hotRuntime()!, key, cssText, scope);
    return;
  }
  if (_adopted.has(key)) return;
  _adopted.add(key);
  const text = scope ? scope(cssText, key) : cssText;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(text);
  if (typeof __THANE_PRERENDER__ !== 'undefined' && __THANE_PRERENDER__) keepText(sheet, text);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
};

/**
 * Adds stylesheets that apply to the whole page. A text is added once, however often it is registered.
 *
 * Tree-shakable: if no module imports this, the bundler strips it.
 */
export function registerGlobalStyles(...styles: string[]): void {
  for (const cssText of styles) __styles(cssText, cssText);
}

// ============================================================================
// Component Registration
// ============================================================================

/**
 * Define a component by its setup function. Its selector, the name of its host element, is derived from the name
 * it is declared under: `MyCounter` is `my-counter`. The compiler turns each call into the component's code; run
 * uncompiled, it throws.
 *
 * @example
 * export const MyCounter = defineComponent(() => ({
 *   template: html`<button>Click me</button>`,
 * }));
 */
export function defineComponent<P extends ComponentProps = {}>(setup: SetupFunction<P>): Component<P>;
export function defineComponent(): never {
  throw new Error(
    "[thane] defineComponent() ran uncompiled. The compiler turns each component's defineComponent() call into the " +
      "component's code: declare it as a const (const Card = defineComponent(...)), import defineComponent from " +
      "'thane' under its own name, and build with thane (thane dev, thane build).",
  );
}

/**
 * Define a page: a component the router shows for one route, which reads that route. Its first argument is the
 * route's pattern as the route table writes it, and `route.params` is typed from it. Everything else is a
 * component's: the template, styles, hooks, and the selector derived from the name it is declared under. The
 * compiler turns each call into the page's code; run uncompiled, it throws.
 *
 * @example
 * export const UserPage = definePage('/users/:id', ({ route }) => html`<h1>User ${route.params.id}</h1>`);
 *
 * // routes.ts: a page is mounted at its own pattern
 * defineRoutes({ '/users/:id': { component: UserPage }, notFound: { component: NotFound } });
 */
export function definePage<const Pattern extends PagePattern>(
  pattern: Pattern,
  setup: (ctx: PageContext<Pattern>) => ComponentReturnType | Fragment,
): Page<Pattern>;
/**
 * Define a page that shows loaded data. `load` gets the route and a signal that aborts when the visitor goes
 * elsewhere meanwhile, and the setup gets what it returned as `data`. The page on screen stays until the load is
 * done, so the next one shows whole: no loading state, and the scroll position and the address's `#id` find their
 * place. A load that returns null or undefined shows the `notFound` route, and one that throws the `error` route.
 *
 * @example
 * export const UserPage = definePage(
 *   '/users/:id',
 *   ({ params }, signal) => fetchUser(params.id, signal),
 *   ({ data }) => {
 *     setMeta({ title: data.name });
 *     return html`<h1>${data.name}</h1>`;
 *   },
 * );
 */
export function definePage<const Pattern extends Exclude<PagePattern, 'loading'>, Data>(
  pattern: Pattern,
  load: (route: RouteContext<Pattern>, signal: AbortSignal) => Data | Promise<Data>,
  setup: (ctx: LoadedPageContext<Pattern, Data>) => ComponentReturnType | Fragment,
): Page<Pattern>;
export function definePage(): never {
  throw new Error(
    "[thane] definePage() ran uncompiled. The compiler turns each page's definePage() call into the page's " +
      "code: declare it as a const (const UserPage = definePage('/users/:id', ...)), import definePage from " +
      "'thane' under its own name, and build with thane (thane dev, thane build).",
  );
}

/**
 * A component's registration.
 *
 * The compiler emits it in place of `defineComponent` for a component that has no lifecycle hooks, and whose setup
 * creates nothing the component would dispose; any other goes through `__registerComponent`. This one never refers
 * to the ownership code, so the bundler leaves that out of an app whose components do not need it.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export function __registerComponentLean(
  hostClass: string,
  setup: (ctx: SetupContext) => ComponentReturnType | Fragment,
  compiledTemplate: HTMLTemplateElement,
): any {
  const component: ComponentRef = {
    __f: (target, props, route) => {
      target.classList.add(hostClass);
      const ctx: SetupContext = { root: target as ComponentRoot, props: props || {}, route };
      const result = setup(ctx) as InternalComponentResult;
      // The template's elements are listed before the clone is inserted: the target may hold other nodes
      const clone = compiledTemplate.content.cloneNode(true) as DocumentFragment;
      const elements = clone.querySelectorAll('*');
      target.append(clone);
      const cleanups: Cleanups = [];
      result.__b?.(ctx, elements, cleanups);
      return () => __endAll(cleanups);
    },
  };
  // In a page the development server serves, a component is swapped when its file changes
  if ((typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) && hotRuntime()) {
    return hotRegister(hotRuntime()!, hostClass, component);
  }
  return component;
}

/**
 * The registration of a component with lifecycle hooks, or whose setup may create what the component owns (a
 * computed, a linked signal, an effect, an `onCleanup()` function).
 * - Lifecycle hooks: `onMount` once the instance is bound, `onDestroy` once its bindings have ended
 * - Ownership: what the setup and `onMount` create ends with the instance, last
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export function __registerComponent(
  hostClass: string,
  setup: (ctx: SetupContext) => ComponentReturnType | Fragment,
  compiledTemplate: HTMLTemplateElement,
): any {
  const whole = (ctx: SetupContext): InternalComponentResult => {
    const owned: Owner = [];
    // Development builds: an error about one of its computeds names the component
    if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) owned._c = hostClass.slice(1);
    const result = __owning(owned, () => setup(ctx)) as InternalComponentResult;
    return {
      __b: (_, elements, cleanups) => {
        result.__b?.(ctx, elements, cleanups);
        if (result.onMount) __owning(owned, result.onMount);
        cleanups.push(() => {
          if (result.onDestroy) __guarded(() => result.onDestroy!());
          __endAll(owned);
        });
      },
    };
  };
  return __registerComponentLean(hostClass, whole, compiledTemplate);
}

/**
 * The registration of a page that loads its data, `definePage('/users/:id', load, ({ data }) => …)`: the router
 * calls `load` before it mounts the page, and hands over what it gave as the route's `data`.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export function __registerPage(
  hostClass: string,
  load: PageLoad,
  setup: (ctx: SetupContext & { data: unknown }) => ComponentReturnType | Fragment,
  compiledTemplate: HTMLTemplateElement,
): any {
  const page = __registerComponent(hostClass, (ctx) => setup({ ...ctx, data: ctx.route!.data }), compiledTemplate);
  page.__l = load;
  return page;
}

type Props = Record<string, unknown>;

const sameProps = (a: Props, b: Props): boolean => {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) if (!Object.is(a[key], b[key])) return false;
  return true;
};

/**
 * A child component whose props are given again, mounted into `host`: one in a list row whose props read the
 * row's item or index as plain values, or one whose props spread a value that reads a signal. A prop that is a
 * plain value is what the child was mounted with, so when the row's item (or the value spread) changes, `u` is
 * called with the props for the new one: when one of them is not the value the child has, the child is destroyed
 * and mounted again with them. A prop that is a getter gives the same value from either object, and what the
 * props follow (under `__pk`) is no prop. `d` destroys it.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export const __rc = (
  child: ComponentRef,
  host: HTMLElement,
  props: Props,
): { u: (props: Props) => void; d: () => void } => {
  let destroy = child.__f(host, props);
  return {
    u: (next) => {
      if (sameProps(props, next)) return;
      destroy();
      host.textContent = '';
      destroy = child.__f(host, (props = next));
    },
    d: () => destroy(),
  };
};

/** What a binding subscribes to: a signal, or anything that calls back when one of several changes */
type Followed = { subscribe: (callback: () => void, skipInitial?: boolean) => () => void };

/**
 * The key of a child's props under which its parent hands it what the props follow. A prop whose value reads a
 * signal is passed as a getter, `{ get label() { return count() > 5 ? 'big' : 'small'; }, [__pk]: count }`, so
 * the child reads the value as it is now, and its bindings that read a prop subscribe to what is under the key.
 * A symbol, so that it is no prop of the child's.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export const __pk: unique symbol = /* @__PURE__ */ Symbol();

const noFollowing = (): void => {};
const followsNothing: Followed = { subscribe: () => noFollowing };

/**
 * What the bindings of a component that read its props subscribe to: what its parent passed under `__pk`, and
 * nothing when the props read no signal (or are those of `mount()`).
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export const __pf = (props: Props): Followed => (props as { [__pk]?: Followed })[__pk] || followsNothing;

/**
 * Several signals as one thing to subscribe to, for the props of a child that read more than one.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export const __any = (...signals: Followed[]): Followed => ({
  subscribe: (callback, skipInitial) => {
    const stops = signals.map((signal) => signal.subscribe(callback, skipInitial));
    return () => {
      __endAll(stops);
    };
  },
});

/** What `mount()` returns: the element the app is in, and how to take the app out of it again. */
export interface MountHandle {
  /** The host element: the component's or the shell's, and for routes mounted alone the target */
  root: ComponentRoot;
  /**
   * Takes the app out: stops the router when there is one, runs `onDestroy`, disposes what the setups own
   * (effects, computeds, `onCleanup` functions), and empties the element
   */
  destroy: () => void;
}

/**
 * Internal mount — attaches a single component to a target element.
 *
 * This is the low-level mount used by the public `mount()` and the router.
 * It only accepts a component or a page (what defineComponent and definePage return).
 *
 * @internal — use the public `mount()` from the runtime barrel instead.
 * @param component - What defineComponent returned, or (from the router) definePage
 * @param target - DOM element to mount to (defaults to document.body)
 * @param props - The component's props
 * @param route - From the router: the route a page is mounted for
 * @returns A MountHandle with the root element and a destroy() function
 * @throws {Error} If the component argument is not a valid defineComponent() or definePage() result
 */
export function mountComponent(
  component: Component<any> | Page,
  target: HTMLElement = document.body,
  props?: Record<string, any>,
  route?: UntypedRouteContext,
): MountHandle {
  // Whoever calls it with something else has a type error too, so a built app does without the check
  if (
    (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) &&
    !(component as Partial<ComponentRef> | undefined)?.__f
  ) {
    throw new Error('Invalid mount component');
  }

  const { className } = target;
  const destroy = (component as unknown as ComponentRef).__f(target, props, route);
  return {
    root: target as ComponentRoot,
    destroy: () => {
      destroy();
      target.className = className;
      target.innerHTML = '';
    },
  };
}

/**
 * Convenience function to tear down a mounted component.
 *
 * Equivalent to calling `handle.destroy()` on the MountHandle returned
 * by `mount()`.  Exported so that teardown is discoverable in the public
 * API alongside `mount()`.
 *
 * @param handle - MountHandle returned by mount()
 */
export function unmount(handle: MountHandle): void {
  handle.destroy();
}

// ============================================================================
// Public mount() — single entry point for all bootstrap modes
// ============================================================================

/** Options for the `mount()` function. */
export interface MountOptions {
  /** The element the app goes into. Defaults to `document.body`. */
  target?: HTMLElement | undefined;
  /** The component's props. */
  props?: Record<string, any> | undefined;
  /** The routes, from `defineRoutes()`: the component is the app's shell, and pages go into its `<router-outlet>` */
  routes?: import('./router.js').RoutesConfig | undefined;
  /** Router-managed scroll restoration (with routes). Defaults to enabled. */
  scrollRestoration?: boolean | import('./router.js').ScrollRestorationConfig | undefined;
  /**
   * How one page changes into the next (with routes): `viewTransition`, from `thane/router`, animates the change
   * with the browser's view transitions. Without it the pages are swapped at once.
   */
  transition?: import('./router.js').RouteTransition | undefined;
}

/** The options of a component alone, which has no use for the router's: with one of them, `routes` is missing */
type ComponentMountOptions = Pick<MountOptions, 'target' | 'props'> & {
  routes?: undefined;
  scrollRestoration?: undefined;
  transition?: undefined;
};
/** The options of what is mounted: a component, alone or as the shell of routes, or the routes alone */
type MountOptionsOf<App> =
  App extends Component<any>
    ? ComponentMountOptions | (MountOptions & { routes: import('./router.js').RoutesConfig })
    : Omit<MountOptions, 'props' | 'routes'>;

/** The router's mount: a shell (or none) and the routes, into the target. @internal */
type RouterMount = (
  shell: Component<any> | undefined,
  routes: import('./router.js').RoutesConfig,
  options: MountOptions,
  target: HTMLElement,
) => MountHandle;

/**
 * Hook for router-aware mount — set by `defineRoutes()` in `router.ts`.
 * When null, only a component is mounted.
 * @internal
 */
let _routerMount: RouterMount | null = null;

/**
 * Called by `defineRoutes()` to install the router-aware mount handler.
 * @internal — not part of the public API.
 */
export function __setRouterMount(fn: RouterMount): void {
  _routerMount = fn;
}

/**
 * Mount a Thane application.
 *
 * - `mount(App)`, `mount(App, { target, props })`: a component, no routing.
 * - `mount(Shell, { routes })`: a shell component, whose `<router-outlet>` the pages go into.
 * - `mount(Routes)`: the routes alone; pages go into the target.
 *
 * `transition` and `scrollRestoration` are the router's options: they go with `routes`, or with the routes
 * mounted alone, and are a type error on a component without routes.
 *
 * Routes come from `defineRoutes()` (`thane/router`).
 *
 * @returns A MountHandle with a `destroy()` method.
 */
export function mount<App extends Component<any> | import('./router.js').RoutesConfig>(
  app: App,
  options?: MountOptionsOf<App>,
): MountHandle;
export function mount(
  app: Component<any> | import('./router.js').RoutesConfig,
  options: MountOptions = {},
): MountHandle {
  const target = options.target ?? document.body;
  const shell = (app as unknown as ComponentRef | undefined)?.__f ? (app as Component<any>) : undefined;
  // The routes alone: defineRoutes() gives every table its notFound route
  const alone = !shell && !!app && 'notFound' in app ? (app as import('./router.js').RoutesConfig) : undefined;
  const routes = shell ? options.routes : alone;
  if (routes) {
    // A route table that defineRoutes() did not make, which the types refuse too
    if ((typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) && !_routerMount) {
      throw new Error('Import defineRoutes from thane/router to use routing');
    }
    return _routerMount!(shell, routes, options as MountOptions, target);
  }
  // A prerendered page's content goes as the app's own is mounted, in the one step
  if (typeof __THANE_PRERENDER__ !== 'undefined' && __THANE_PRERENDER__) {
    const page = pageContent(target);
    let handle!: MountHandle;
    takeOver(target, () => {
      for (const node of page) node.remove();
      handle = mountComponent(shell ?? (app as Component<any>), target, options.props);
    });
    return handle;
  }
  // Neither a component nor routes: mountComponent reports it
  return mountComponent(shell ?? (app as Component<any>), target, options.props);
}
