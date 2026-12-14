import type { CarePlan, DraftResponse } from './types';

async function send<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: signal ?? null,
  }).catch((err: unknown) => {
    if (signal?.aborted) throw err;
    throw new Error("Can't reach Huddle. Check your internet and try again.");
  });
  const answer = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(answer.error ?? 'Something went wrong. Please try again.');
  return answer;
}

export const draftPlan = (author: string, request: string, current: CarePlan | null, signal: AbortSignal) =>
  send<DraftResponse>('/plan/draft', { author, request, current }, signal);

export const savePlan = (author: string, request: string, plan: CarePlan, basedOn: number) =>
  send('/plan', { author, request, plan, basedOn });

export const playDemo = () => send('/demo', {});

/** The private link carries the key after "#". Trade it for a cookie and take it out of the address bar. */
export async function signInFromLink(): Promise<void> {
  const key = /^#key=(.+)$/.exec(location.hash)?.[1];
  if (!key) return;
  history.replaceState(null, '', location.pathname);
  await send('/sign-in', { key });
}
