/**
 * Component implementation — defineComponent API.
 * Uses native DOM (no Shadow DOM). Scoped styles via adoptedStyleSheets.
 */

import { __owning, type Owner } from './signal.js';
import type { PagePattern, RouteContext, UntypedRouteContext } from './router.js';
import type { Fragment } from './markers.js';
import { hotRegister, hotRuntime, hotStyles } from './hot.js';
import { keepText, pageContent, takeOver } from './prerendered.js';
import { whenMounted } from './dom-binding.js';

/** False in a production build, which leaves the development server's hot swapping out */
declare const __THANE_DEV__: boolean | undefined;
/**
 * True in a production build with `--prerender`, whose pages come with the app's content (see prerendered.ts);
 * false in any other production build, which leaves what takes such a page over out. Off everywhere else: a
 * development build reads a name nothing sets.
 */
declare const __THANE_PRERENDER__: boolean | undefined;
/** Defined by a production build: false when the app has no list, or no component with an `onMount`. */
declare const __THANE_ROW_MOUNTS__: boolean | undefined;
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
   * of the template it binds, in document order, taken from the clone before it is inserted.
   */
  __b?: (ctx: ComponentContext, elements: NodeListOf<Element>) => (() => void) | void;
}

/** A component's setup: its template, styles and hooks, or its template alone (`() => html`…``) */
type SetupFunction<P = {}> = (ctx: ComponentContext<P>) => ComponentReturnType | Fragment;

/**
 * @internal — What a registered setup is called with: a component's context and a page's are one object. The
 * route is the router's, given to the page it mounts; a component has none.
 */
type SetupContext = ComponentContext<any> & { route: UntypedRouteContext | undefined };

/** @internal */
interface ComponentInstance {
  root: ComponentRoot;
  __onDestroy?: () => void;
  __bindingsCleanup?: () => void;
}

/** @internal */
interface ComponentRef {
  __f: (target: HTMLElement, props?: any, route?: UntypedRouteContext) => ComponentInstance;
}

/** @internal */

/** @internal — A `<template>` holding `markup`: every compiled template (component, list row, empty list) is one. */
export const __T = (markup: string): HTMLTemplateElement => {
  const t = document.createElement('template');
  t.innerHTML = markup;
  return t;
};

// ============================================================================
// Style Management
// ============================================================================

const skipString = (s: string, i: number): number => {
  const q = s[i];
  // A backslash takes the character after it: `\"` is a quote of the string, and `\\` a backslash of it
  while (++i < s.length && s[i] !== q) if (s[i] === '\\') i++;
  return i;
};

function splitSelectorList(selectorList: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < selectorList.length; i++) {
    const ch = selectorList[i];

    if (ch === "'" || ch === '"') {
      i = skipString(selectorList, i);
      continue;
    }

    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;

    if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      parts.push(selectorList.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(selectorList.slice(start));
  return parts;
}

function scopeSingleSelector(selector: string, hostSelector: string): string {
  const trimmed = selector.trim();
  if (!trimmed) return trimmed;

  if (trimmed.includes('&')) {
    return trimmed.replace(/&/g, hostSelector);
  }

  if (trimmed.startsWith(':host(')) {
    const end = findMatchingBrace(trimmed, ':host'.length);
    if (end !== -1) {
      const hostSuffix = trimmed.slice(':host('.length, end).trim();
      const rest = trimmed.slice(end + 1);
      return `${hostSelector}${hostSuffix}${rest}`;
    }
  }

  if (trimmed === ':host') return hostSelector;
  if (trimmed.startsWith(':host')) return `${hostSelector}${trimmed.slice(':host'.length)}`;

  return `${hostSelector} ${trimmed}`;
}

// The `}` or `)` that closes the `{` or `(` at openIndex, outside strings; -1 if none
function findMatchingBrace(source: string, openIndex: number): number {
  const open = source[openIndex];
  const close = open === '(' ? ')' : '}';
  let depth = 0;

  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];

    if (ch === "'" || ch === '"') {
      i = skipString(source, i);
      continue;
    }

    if (ch === open) depth++;
    if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }

  return -1;
}

export function scopeCssRules(cssText: string, hostSelector: string): string {
  let out = '';
  let cursor = 0;

  while (cursor < cssText.length) {
    const open = cssText.indexOf('{', cursor);
    if (open === -1) {
      out += cssText.slice(cursor);
      break;
    }

    const prelude = cssText.slice(cursor, open);
    const close = findMatchingBrace(cssText, open);
    if (close === -1) {
      out += cssText.slice(cursor);
      break;
    }

    const body = cssText.slice(open + 1, close);
    const preludeTrimmed = prelude.trim();

    if (!preludeTrimmed) {
      out += `${prelude}{${body}}`;
      cursor = close + 1;
      continue;
    }

    if (preludeTrimmed.startsWith('@')) {
      if (/^@(media|supports|layer|container|document)/.test(preludeTrimmed)) {
        out += `${prelude}{${scopeCssRules(body, hostSelector)}}`;
      } else {
        out += `${prelude}{${body}}`;
      }
      cursor = close + 1;
      continue;
    }

    const scopedSelectors = splitSelectorList(prelude)
      .map((selector) => scopeSingleSelector(selector, hostSelector))
      .join(', ');

    out += `${scopedSelectors}{${body}}`;
    cursor = close + 1;
  }

  return out;
}

/**
 * The keyframes a component's stylesheet defines are its own: `@keyframes spin` becomes
 * `@keyframes card-spin`, and so does every `animation` or `animation-name` in the stylesheet
 * that names it. A name the stylesheet does not define, such as a global animation, stays.
 */
export const scopeKeyframes = (cssText: string, scope: string): string => {
  const names = new Set(Array.from(cssText.matchAll(/keyframes\s+([\w-]+)/g), (match) => match[1]));
  // One pass renames the names after `keyframes` (a definition) and in an `animation` or `animation-name` value
  return names.size
    ? cssText.replace(
        /(keyframes\s+|animation(?:-name)?\s*:)([^;{}]*)/g,
        (_, head: string, rest: string) =>
          head + rest.replace(/[\w-]+/g, (name) => (names.has(name) ? scope + '-' + name : name)),
      )
    : cssText;
};

/** The texts `registerGlobalStyles()` has added: each is added once */
const _globalRegistered = new Set<string>();

/**
 * Adds stylesheets that apply to the whole page. A text is added once, however often it is registered.
 *
 * Tree-shakable: if no module imports this, the bundler strips it.
 */
export function registerGlobalStyles(...styles: string[]): void {
  for (const cssText of styles) {
    if (!_globalRegistered.has(cssText)) {
      _globalRegistered.add(cssText);
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(cssText);
      if (typeof __THANE_PRERENDER__ !== 'undefined' && __THANE_PRERENDER__) keepText(sheet, cssText);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }
  }
}

/** @internal — null when no component uses styles (zero cost). */
let _onStyles: ((selector: string, cssText: string) => void) | null = null;

/**
 * Enable component-scoped styles: each top-level selector gets the component's class before it, and the
 * sheet is adopted (`adoptedStyleSheets`).
 * Compiler injects this call in component files that use `styles`.
 * @internal
 */
export function __enableComponentStyles(): void {
  if (_onStyles) return;
  const registered = new Set<string>();
  _onStyles = (selector, cssText) => {
    // A page the development server serves replaces a component's sheet when its file changes
    if ((typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) && hotRuntime()) {
      hotStyles(hotRuntime()!, selector, scopeCssRules(cssText, `.${selector}`));
      return;
    }
    if (!registered.has(selector)) {
      registered.add(selector);
      const scopedCss = scopeCssRules(cssText, `.${selector}`);
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(scopedCss);
      if (typeof __THANE_PRERENDER__ !== 'undefined' && __THANE_PRERENDER__) keepText(sheet, scopedCss);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }
  };
}

let _keyframesScoped = false;

/**
 * Scope the keyframes of component stylesheets as well (see scopeKeyframes). The compiler calls it
 * from each module whose stylesheet defines keyframes, so an app without any bundles none of this.
 * @internal
 */
export function __enableKeyframeScoping(): void {
  if (_keyframesScoped) return;
  _keyframesScoped = true;
  __enableComponentStyles();
  const register = _onStyles!;
  _onStyles = (selector, cssText) => register(selector, scopeKeyframes(cssText, selector));
}

// ============================================================================
// Component Registration
// ============================================================================

/**
 * Define a component by its setup function. Its selector, the class of its host element, is derived from the name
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
export function definePage(): never {
  throw new Error(
    "[thane] definePage() ran uncompiled. The compiler turns each page's definePage() call into the page's " +
      "code: declare it as a const (const UserPage = definePage('/users/:id', ...)), import definePage from " +
      "'thane' under its own name, and build with thane (thane dev, thane build).",
  );
}

/**
 * A component's registration, with everything a component can have.
 *
 * The compiler emits `__registerComponent` in place of `defineComponent` or `definePage` for a component
 * with styles or lifecycle hooks, or whose setup may create what the component owns (a computed, a linked
 * signal, an effect, an `onCleanup()` function). Any other component gets `__registerComponentLean`.
 * - Styles registration (guarded, zero-cost when no styles)
 * - Lifecycle hooks (guarded, zero-cost when absent)
 * - Ownership: what the setup and `onMount` create is disposed with the instance
 * - Pre-compiled templates (always provided by the compiler)
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export function __registerComponent(
  selector: string,
  setup: (ctx: SetupContext) => ComponentReturnType | Fragment,
  compiledTemplate: HTMLTemplateElement,
): any {
  let stylesRegistered = false;

  const factory = (
    target: HTMLElement,
    props?: Record<string, any>,
    route?: UntypedRouteContext,
  ): ComponentInstance => {
    target.classList.add(selector);
    const root = target as ComponentRoot;

    const ctx: SetupContext = {
      root,
      props: (props || {}) as Readonly<any>,
      route,
    };
    // What the setup and onMount create (computeds, effects, onCleanup functions) is destroyed with the component
    const owned: Owner = [];
    // Development builds: an error about one of its computeds names the component
    if (typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) owned._c = selector;
    const result = __owning(owned, () => setup(ctx)) as InternalComponentResult;

    if (_onStyles && !stylesRegistered && result.styles) {
      _onStyles(selector, result.styles);
      stylesRegistered = true;
    }

    // The template's elements are listed before the clone is inserted: the target may hold other nodes
    const clone = compiledTemplate.content.cloneNode(true) as DocumentFragment;
    const elements = clone.querySelectorAll('*');
    root.append(clone);
    const bindingsCleanup = result.__b?.(ctx, elements);
    if (result.onMount) {
      // In a row that a list creates outside the document, it waits until the row is in
      if (typeof __THANE_ROW_MOUNTS__ === 'undefined' || __THANE_ROW_MOUNTS__) {
        whenMounted(root, () => __owning(owned, result.onMount!));
      } else __owning(owned, result.onMount);
    }

    const instance: ComponentInstance = { root };
    if (bindingsCleanup) {
      instance.__bindingsCleanup = bindingsCleanup;
    }
    // Its destroy: onDestroy, then what the setup and onMount own, each once, in the order they were made
    instance.__onDestroy = () => {
      result.onDestroy?.();
      for (const cleanup of owned.splice(0)) cleanup();
    };
    return instance;
  };

  // In a page the development server serves, a component is swapped when its file changes
  if ((typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) && hotRuntime()) {
    return hotRegister(hotRuntime()!, selector, { __f: factory });
  }
  return { __f: factory };
}

/**
 * Lean component registration — no styles, no lifecycle hooks, nothing owned.
 *
 * The compiler emits this variant for a component that has no `styles` property and no lifecycle hooks,
 * and whose setup creates nothing the component would dispose. Because the lean function never references
 * `_onStyles` or the ownership code, the bundler can tree-shake the styles subsystem and the ownership code
 * when no component in the app uses them.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export function __registerComponentLean(
  selector: string,
  setup: (ctx: SetupContext) => ComponentReturnType | Fragment,
  compiledTemplate: HTMLTemplateElement,
): any {
  const factory = (
    target: HTMLElement,
    props?: Record<string, any>,
    route?: UntypedRouteContext,
  ): ComponentInstance => {
    target.classList.add(selector);
    const root = target as ComponentRoot;
    const ctx: SetupContext = {
      root,
      props: (props || {}) as Readonly<any>,
      route,
    };
    const result = setup(ctx) as InternalComponentResult;
    // The template's elements are listed before the clone is inserted: the target may hold other nodes
    const clone = compiledTemplate.content.cloneNode(true) as DocumentFragment;
    const elements = clone.querySelectorAll('*');
    root.append(clone);
    const bindingsCleanup = result.__b?.(ctx, elements);
    const instance: ComponentInstance = { root };
    if (bindingsCleanup) instance.__bindingsCleanup = bindingsCleanup;
    return instance;
  };
  if ((typeof __THANE_DEV__ === 'undefined' || __THANE_DEV__) && hotRuntime()) {
    return hotRegister(hotRuntime()!, selector, { __f: factory });
  }
  return { __f: factory };
}

/**
 * Destroy-child helper — returns a cleanup thunk for a child ComponentInstance.
 *
 * The compiler injects `_subs.push(__dc(Child.__f(el, props)))` so that the
 * parent's cleanup chain automatically tears down every child.
 *
 * Only imported when the component actually has child mounts — otherwise
 * the bundler tree-shakes it entirely.
 *
 * @internal — emitted by the compiler; not part of the public API.
 */
export const __dc =
  (i: ComponentInstance): (() => void) =>
  () => {
    if (i.__bindingsCleanup) i.__bindingsCleanup();
    if (i.__onDestroy) i.__onDestroy();
  };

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
  let destroy = __dc(child.__f(host, props));
  return {
    u: (next) => {
      if (sameProps(props, next)) return;
      destroy();
      host.textContent = '';
      destroy = __dc(child.__f(host, (props = next)));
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
      for (const stop of stops) stop();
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
  // Both registrations (__registerComponent, __registerComponentLean) store the factory as __f on the ref.
  const factory = (component as unknown as ComponentRef | undefined)?.__f;
  if (!factory) {
    throw new Error('Invalid mount component');
  }

  const originalClassName = target.className;
  const instance = factory(target, props, route);
  return {
    root: instance.root,
    destroy: () => {
      if (instance.__bindingsCleanup) instance.__bindingsCleanup();
      if (instance.__onDestroy) instance.__onDestroy();
      instance.root.className = originalClassName;
      instance.root.innerHTML = '';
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

/** What the type checker shows for one of the router's options on a mount that has no routes */
type NeedsRoutes = "This option is the router's: it is read only when `routes` is given too.";
/** `mount(App, options)`, a component alone: the router's options are refused, with that message */
type ComponentMountOptions = Pick<MountOptions, 'target' | 'props'> & {
  routes?: undefined;
  scrollRestoration?: NeedsRoutes;
  transition?: NeedsRoutes;
};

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
export function mount(component: Component<any>, options?: ComponentMountOptions): MountHandle;
export function mount(
  shell: Component<any>,
  options: MountOptions & { routes: import('./router.js').RoutesConfig },
): MountHandle;
export function mount(
  routes: import('./router.js').RoutesConfig,
  options?: Omit<MountOptions, 'props' | 'routes'>,
): MountHandle;
export function mount(
  app: Component<any> | import('./router.js').RoutesConfig,
  options: MountOptions | ComponentMountOptions = {},
): MountHandle {
  const target = options.target ?? document.body;
  const shell = (app as unknown as ComponentRef | undefined)?.__f ? (app as Component<any>) : undefined;
  // The routes alone: defineRoutes() gives every table its notFound route
  const alone = !shell && !!app && 'notFound' in app ? (app as import('./router.js').RoutesConfig) : undefined;
  const routes = shell ? options.routes : alone;
  if (routes) {
    if (!_routerMount) throw new Error('Import defineRoutes from thane/router to use routing');
    return _routerMount(shell, routes, options as MountOptions, target);
  }
  // A prerendered page's content goes as the app's own is mounted, in the one step
  if (typeof __THANE_PRERENDER__ !== 'undefined' && __THANE_PRERENDER__) {
    const page = pageContent(target);
    let handle!: MountHandle;
    takeOver(target, () => {
      for (const node of page.nodes) node.remove();
      handle = mountComponent(shell ?? (app as Component<any>), target, options.props);
    });
    return handle;
  }
  // Neither a component nor routes: mountComponent reports it
  return mountComponent(shell ?? (app as Component<any>), target, options.props);
}
