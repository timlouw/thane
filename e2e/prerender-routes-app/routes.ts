import { defineRoutes } from 'thane/router';
import { PaHome } from './pages/home.js';

const Routes = defineRoutes({
  '/': { component: PaHome, meta: { title: 'Routes alone' } },
  '/later': { component: () => import('./pages/later.js').then((m) => m.PaLater), meta: { title: 'Later' } },
  'notFound': { component: () => import('./pages/not-found.js').then((m) => m.PaNotFound) },
});

export default Routes;
