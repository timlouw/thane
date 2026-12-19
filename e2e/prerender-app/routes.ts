import { defineRoutes } from 'thane/router';
import { HomePage } from './pages/home.js';

const Routes = defineRoutes({
  '/': { component: HomePage, meta: { title: 'Home' } },
  '/about': {
    component: () => import('./pages/about.js').then((m) => m.AboutPage),
    meta: { title: 'About', description: 'About the prerendered site' },
  },
  '/users/:id': { component: () => import('./pages/user.js').then((m) => m.UserPage) },
  '/old-about': { redirectTo: '/about' },
  '/members': { component: () => import('./pages/about.js').then((m) => m.AboutPage), canEnter: () => false },
  'notFound': { component: () => import('./pages/not-found.js').then((m) => m.NotFoundPage) },
});

export default Routes;
