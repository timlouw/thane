/**
 * A site built with `--prerender`: a shell with a field of its own, a page with a form and data it loads, a page
 * that is loaded lazily, a route with a parameter (which has no page of its own) and a route that redirects. Its
 * own TypeScript project, so its generated route types do not meet another app's.
 */
import { mount } from 'thane';
import Routes from './routes.js';
import { Shell } from './shell.js';

mount(Shell, { routes: Routes, scrollRestoration: false });
