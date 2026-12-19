import { defineRoutes } from 'thane/router';
import { PaHome, PaNotFound } from './pages/home.js';

const Routes = defineRoutes({
  '/': { component: PaHome, meta: { title: 'Routes alone' } },
  '/later': { component: () => import('./pages/later.js').then((m) => m.PaLater), meta: { title: 'Later' } },
  'notFound': { component: PaNotFound },
});

export default Routes;
