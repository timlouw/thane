import { mount } from 'thane';
import { markActiveLinks, navigate, viewTransition } from 'thane/router';
import { RouterShell } from './shell.js';
import Routes from './routes.js';

markActiveLinks();
mount(RouterShell, {
  routes: Routes,
  scrollRestoration: true,
  // The transition specs open the app with ?transitions; the other specs swap the pages at once
  transition: new URLSearchParams(window.location.search).has('transitions') ? viewTransition : undefined,
});

// The specs navigate from outside the app, as code that imports navigate does
(window as unknown as { navigate: typeof navigate }).navigate = navigate;
