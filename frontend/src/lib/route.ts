import { useSyncExternalStore } from 'react';

export const STEPS = ['info', 'people', 'workflows', 'activity'] as const;
export type Step = (typeof STEPS)[number];

export type Route = { page: 'circles' } | { page: 'street' } | { page: 'circle'; id: string; step: Step; workflow: string | null };

function parse(hash: string): Route {
  const [, page, id, step, workflow] = hash.replace(/^#/, '').split('/');
  if (page === 'c' && id) {
    const known = STEPS.find((s) => s === step);
    return { page: 'circle', id: decodeURIComponent(id), step: known ?? 'info', workflow: workflow ? decodeURIComponent(workflow) : null };
  }
  if (page === 'street') return { page: 'street' };
  return { page: 'circles' };
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(
    (fn) => {
      window.addEventListener('hashchange', fn);
      return () => {
        window.removeEventListener('hashchange', fn);
      };
    },
    () => location.hash,
  );
  return parse(hash);
}

export function href(route: Route): string {
  if (route.page === 'circles') return '#/';
  if (route.page === 'street') return '#/street';
  const base = `#/c/${encodeURIComponent(route.id)}/${route.step}`;
  return route.workflow ? `${base}/${encodeURIComponent(route.workflow)}` : base;
}

export function go(route: Route): void {
  location.hash = href(route);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
