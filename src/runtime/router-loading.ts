/**
 * What shows while the next page is on its way: the route table's `loading` entry.
 *
 * It is an element of its own over the page on screen, which stays mounted under it. So nothing of that page is
 * lost when the visitor goes back before the next one is there: what was typed, its state, and its scroll
 * position. How much of the page it covers is the CSS of the loading page: a bar, a box, or the whole screen.
 *
 * The element is a manual popover: the browser shows it over everything else, whatever `z-index` the app uses, and
 * gives it a place in the middle of the screen until a stylesheet says another.
 *
 * Every use of this module is behind `__THANE_LOADING__`: an app holds none of it whose table says `loading: false`, or
 * says nothing of it and has no page that loads its data (route-head.ts, routeTablesOf).
 */

import { mountComponent, type Component, type MountHandle, type Page } from './component.js';
import type { UntypedRouteContext } from './router.js';

/**
 * False in a production build of an app that has a loading page of its own: the bar is then left out. Undefined
 * everywhere else, which keeps it.
 */
declare const __THANE_LOADING_BAR__: boolean | undefined;

interface LoadingDelay {
  /** How long the next page may take before this shows, in milliseconds: 200, so that a fast one shows nothing */
  delay?: number | undefined;
}

/** The thin bar along the top of the screen. An app with a page that loads its data has it without asking */
export interface LoadingBar extends LoadingDelay {
  /** Any CSS colour, `'tomato'` or `'var(--brand)'`. The colour of the app's text without it */
  color?: string | undefined;
  /** Its height, any CSS length: `'3px'` without it */
  height?: string | undefined;
  /** What a screen reader calls it: `'Loading'` without it */
  label?: string | undefined;
  component?: undefined;
}

/** A page of the app's own, `definePage('loading', ({ route }) => …)`, in the place of the bar */
export interface LoadingPage extends LoadingDelay {
  /** The page itself, not a function that loads it: it has to be there before the page it stands in for */
  component: Component<any> | Page;
  color?: undefined;
  height?: undefined;
  label?: undefined;
}

/** A route table's `loading`: the bar as the app wants it, a page of its own, or `false` for nothing */
export type RouteLoading = LoadingBar | LoadingPage | false;

let _element: HTMLElement | undefined;
let _page: MountHandle | undefined;
let _timer: ReturnType<typeof setTimeout> | undefined;

/** The next page is there, and waits only for the transition to it: what does not show by now is not needed */
export const holdLoading = (): void => clearTimeout(_timer);

/** The next page takes its place on screen, or is not coming */
export const endLoading = (): void => {
  clearTimeout(_timer);
  _page?.destroy();
  _element?.remove();
  _page = _element = undefined;
};

const show = (
  { component, color, height, label }: LoadingBar | LoadingPage,
  route: () => UntypedRouteContext,
): void => {
  endLoading();
  const element = (_element = document.createElement('router-loading'));
  element.setAttribute('popover', 'manual');
  // A prerendered page that was served for another address is hidden until the app shows its own
  element.style.visibility = 'visible';
  document.body.append(element);
  if (component) _page = mountComponent(component, element, undefined, route());
  else if (typeof __THANE_LOADING_BAR__ === 'undefined' || __THANE_LOADING_BAR__) {
    element.role = 'progressbar';
    element.ariaLabel = label ?? 'Loading';
    element.style.cssText +=
      `position:fixed;inset:0 auto auto 0;width:100%;height:${height ?? '3px'};margin:0;padding:0;border:0;` +
      `color:inherit;background:${color ?? 'currentColor'};transform-origin:0 0`;
    // How long the page will take is not known: the bar is quick at first and never arrives
    element.animate(
      { transform: ['scaleX(0)', 'scaleX(.95)'] },
      { duration: 12000, easing: 'cubic-bezier(0,.9,.3,1)', fill: 'forwards' },
    );
  }
  element.showPopover?.();
};

/**
 * A navigation has started. What `loading` says shows when the page is not there after the delay, and at once when
 * it is on screen already for the navigation this one overtakes.
 */
export const startLoading = (loading: LoadingBar | LoadingPage, route: () => UntypedRouteContext): void => {
  clearTimeout(_timer);
  if (_element) show(loading, route);
  else _timer = setTimeout(() => show(loading, route), loading.delay ?? 200);
};
