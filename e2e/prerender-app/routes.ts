import { defineRoutes } from 'thane/router';
import { PrHome } from './pages/home.js';

const Routes = defineRoutes({
  '/': { component: PrHome, meta: { title: 'Home' } },
  '/about': {
    component: () => import('./pages/about.js').then((m) => m.PrAbout),
    meta: { title: 'About', description: 'About the prerendered site' },
  },
  '/users/:id': { component: () => import('./pages/user.js').then((m) => m.UserPage) },
  '/old-about': { redirectTo: '/about' },
  '/members': { component: () => import('./pages/about.js').then((m) => m.PrAbout), canEnter: () => false },
  'notFound': { component: () => import('./pages/not-found.js').then((m) => m.NotFoundPage) },
});

export default Routes;
