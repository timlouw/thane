/**
 * A site built with `--prerender`: a banner mounted on its own, a shell with fields of its own, a page with a
 * form and data it loads, a page that is loaded lazily, a route with a parameter (which has no page of its own), a
 * route that redirects and one whose guard says no. Its own TypeScript project, so its generated route types do
 * not meet another app's.
 */
import { mount } from 'thane';
import { Banner } from './banner.js';
import Routes from './routes.js';
import { Shell } from './shell.js';

mount(Banner, { target: document.getElementById('banner')! });
mount(Shell, { routes: Routes, scrollRestoration: false });
