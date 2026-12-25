import { defineRoutes, searchString } from 'thane/router';
import { HomePage } from './pages/home.js';

const Routes = defineRoutes({
  '/': { component: HomePage, meta: { title: 'Home' } },
  '/about': { component: () => import('./pages/about.js').then((m) => m.AboutPage), meta: { title: 'About' } },
  '/users/:id': {
    component: () => import('./pages/user.js').then((m) => m.UserPage),
    meta: { title: 'User' },
    search: { tab: searchString('none') },
  },
  '/notes/:id': { component: () => import('./pages/note.js').then((m) => m.NotePage) },
  '/old-about': { redirectTo: '/about' },
  '/members/:id': { redirectTo: (route) => `/users/${route.params.id}` },
  // Entered only when the query says so; otherwise sent home
  '/private': {
    component: () => import('./pages/about.js').then((m) => m.AboutPage),
    canEnter: (route) => route.searchParams.get('key') === 'open' || '/',
  },
  'notFound': {
    component: () => import('./pages/not-found.js').then((m) => m.NotFoundPage),
    meta: { title: '404 — Not Found' },
  },
  'error': { component: () => import('./pages/error.js').then((m) => m.ErrorPage), meta: { title: 'Error' } },
});

export default Routes;
