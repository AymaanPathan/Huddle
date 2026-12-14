import type { CarePlan, ContactInput, DraftResponse, Overview, ParentInput } from './types';

async function send<T>(path: string, body: unknown, signal?: AbortSignal, method = 'POST'): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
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

export const saveParent = (author: string, details: ParentInput) => send('/circle/parent', { author, details }, undefined, 'PUT');

export const addPerson = (author: string, details: ContactInput) => send<{ id: string }>('/circle/people', { author, details });

export const savePerson = (author: string, id: string, details: ContactInput) =>
  send<{ id: string }>(`/circle/people/${id}`, { author, details }, undefined, 'PUT');

export const removePerson = (author: string, id: string) => send(`/circle/people/${id}`, { author }, undefined, 'DELETE');

export async function getOverview(): Promise<Overview | null> {
  const res = await fetch('/api/overview').catch(() => null);
  return res?.ok ? ((await res.json()) as Overview) : null;
}

export const huddleAction = (author: string, id: string, action: 'take' | 'done') => send(`/huddles/${id}/${action}`, { author });

type PracticeStep =
  | { do: 'call' | 'hang_up' }
  | { do: 'say'; text: string }
  | { do: 'press_1' | 'helper_hang_up'; contact: string };

export const practise = (step: PracticeStep) => send('/practice', step);

export const playDemo = () => send('/demo', {});

/** The private link carries the key after "#". Trade it for a cookie and take it out of the address bar. */
export async function signInFromLink(): Promise<void> {
  const key = /^#key=(.+)$/.exec(location.hash)?.[1];
  if (!key) return;
  history.replaceState(null, '', location.pathname);
  await send('/sign-in', { key });
}
