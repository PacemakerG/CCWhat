import type { Route, Page } from '../types';
const pages = new Set(['sessions','tasks','overview','timeline','reqresp','differential','diagnostics','settings']);
export function parseRoute(location: Pick<Location, 'hash' | 'search' | 'pathname'>): Route {
  const [name, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const params = new URLSearchParams(query);
  const legacy = new URLSearchParams(location.search);
  const get = (key: string) => params.get(key) ?? legacy.get(key) ?? '';
  const fallback = location.pathname.endsWith('req-resp.html') ? 'reqresp' : location.pathname.endsWith('session-gantt.html') ? 'timeline' : 'sessions';
  return {page: (pages.has(name) ? name : fallback) as Page, session: get('session') || get('sessionId'),
    event: get('event'), date: get('date'), q: get('q'), change: get('change') || get('openspecChange')};
}
export function routeHash(route: Route): string {
  const params = new URLSearchParams();
  for (const key of ['session','event','date','q','change'] as const) if (route[key]) params.set(key, route[key]);
  return '#/' + route.page + (params.size ? '?' + params.toString() : '');
}
