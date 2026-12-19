import { defineRoutes } from 'thane/router';
import { HomePage, NotFoundPage } from './pages/home.js';

const Routes = defineRoutes({
  '/': { component: HomePage, meta: { title: 'Routes alone' } },
  '/later': { component: () => import('./pages/later.js').then((m) => m.LaterPage), meta: { title: 'Later' } },
  'notFound': { component: NotFoundPage },
});

export default Routes;
