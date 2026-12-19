/**
 * Routes mounted alone, without a shell, built with `--prerender`: the pages go into an element of the page. Its
 * own TypeScript project, so its generated route types do not meet another app's.
 */
import { mount } from 'thane';
import Routes from './routes.js';

// The handle is the tests': one of them takes the app out before its first page has loaded
(window as unknown as { paApp: unknown }).paApp = mount(Routes, {
  target: document.getElementById('app')!,
  scrollRestoration: false,
});
