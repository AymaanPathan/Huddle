import type { Kind } from './situation';

/** The colour of where someone stands, in the town and on the page. */
export const COLOR: Record<Kind, string> = {
  needs: '#e5484d',
  'on-call': '#ff8a3d',
  ringing: '#ff8a3d',
  texted: '#e9a23b',
  coming: '#22b07d',
  there: '#16935f',
  yes: '#22b07d',
  done: '#16935f',
  no: '#c0574f',
  silent: '#a19a90',
  next: '#7d86f0',
  free: '#cfc6b8',
  busy: '#cfc6b8',
  invited: '#cfc6b8',
};
