import { api } from './api.mjs';
import catalog from '../public/katalog/katalog.json';

export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith('/api/')) {
      return api(request, env, catalog, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
