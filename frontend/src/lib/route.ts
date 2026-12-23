import { useSyncExternalStore } from 'react';

export const STEPS = ['info', 'people', 'workflows', 'activity'] as const;
export type Step = (typeof STEPS)[number];
const SPACE_TABS = ['world', 'requests', 'workflows', 'people'] as const;
export type SpaceTab = (typeof SPACE_TABS)[number];

export type Route =
  | { page: 'spaces' }
  | { page: 'space'; id: string; tab: SpaceTab }
  | { page: 'join'; token: string }
  | { page: 'circles' }
  | { page: 'street' }
  | { page: 'circle'; id: string; step: Step; workflow: string | null };

function parse(hash: string): Route {
  const [, page, id, step, workflow] = hash.replace(/^#/, '').split('/');
  if (page === 's' && id) return { page: 'space', id: decode(id), tab: SPACE_TABS.find((t) => t === step) ?? 'world' };
  if (page === 'join' && id) return { page: 'join', token: decode(id) };
  if (page === 'c' && id) {
    const known = STEPS.find((s) => s === step);
    return { page: 'circle', id: decode(id), step: known ?? 'info', workflow: workflow ? decode(workflow) : null };
  }
  if (page === 'circles') return { page: 'circles' };
  if (page === 'street') return { page: 'street' };
  return { page: 'spaces' };
}

/** A link cut off in a text message can end in half a character. */
function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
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
  switch (route.page) {
    case 'spaces':
      return '#/';
    case 'space':
      return `#/s/${encodeURIComponent(route.id)}/${route.tab}`;
    case 'join':
      return `#/join/${encodeURIComponent(route.token)}`;
    case 'circles':
      return '#/circles';
    case 'street':
      return '#/street';
    case 'circle': {
      const base = `#/c/${encodeURIComponent(route.id)}/${route.step}`;
      return route.workflow ? `${base}/${encodeURIComponent(route.workflow)}` : base;
    }
  }
}

export function go(route: Route): void {
  location.hash = href(route);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
