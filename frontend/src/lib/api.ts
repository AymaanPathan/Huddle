import type {
  ActivityView,
  CarePlan,
  CircleDetail,
  CircleSummary,
  ContactInput,
  DraftResponse,
  ParentInput,
  WorkflowView,
} from './types';

/** A message from Huddle that the family can read. `status` is the HTTP status, or 0 when Huddle can't be reached. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    signal: signal ?? null,
  }).catch((err: unknown) => {
    if (signal?.aborted) throw err;
    throw new ApiError("Can't reach Huddle. Is the backend running?", 0);
  });
  const answer = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    if (res.status === 401) locked.forEach((fn) => { fn(); });
    throw new ApiError(answer.error ?? 'Something went wrong. Please try again.', res.status);
  }
  return answer;
}

const locked = new Set<() => void>();
/** Called when the browser has no family key. */
export function onLocked(fn: () => void): () => void {
  locked.add(fn);
  return () => locked.delete(fn);
}

const c = (circle: string) => `/circles/${encodeURIComponent(circle)}`;

export const api = {
  circles: () => request<CircleSummary[]>('GET', '/circles'),
  createCircle: (name: string) => request<{ id: string }>('POST', '/circles', { name }),
  circle: (id: string) => request<CircleDetail>('GET', c(id)),
  renameCircle: (id: string, name: string) => request('PATCH', c(id), { name }),
  deleteCircle: (id: string) => request('DELETE', c(id)),

  saveParent: (id: string, details: ParentInput) => request('PUT', `${c(id)}/parent`, { details }),
  addPerson: (id: string, details: ContactInput) => request<{ id: string }>('POST', `${c(id)}/people`, { details }),
  savePerson: (id: string, person: string, details: ContactInput) =>
    request<{ id: string }>('PUT', `${c(id)}/people/${person}`, { details }),
  removePerson: (id: string, person: string) => request('DELETE', `${c(id)}/people/${person}`, {}),

  workflows: (id: string) => request<WorkflowView[]>('GET', `${c(id)}/workflows`),
  draft: (id: string, prompt: string, workflowId: string | null, signal: AbortSignal) =>
    request<DraftResponse>('POST', `${c(id)}/workflows/draft`, { prompt, workflowId }, signal),
  saveWorkflow: (id: string, input: { name: string; prompt: string; plan: CarePlan; workflowId: string | null }) =>
    request<{ id: string }>('POST', `${c(id)}/workflows`, input),
  setWorkflow: (id: string, workflow: string, enabled: boolean) => request('PATCH', `${c(id)}/workflows/${workflow}`, { enabled }),
  deleteWorkflow: (id: string, workflow: string) => request('DELETE', `${c(id)}/workflows/${workflow}`, {}),

  activity: (id: string) => request<ActivityView>('GET', `${c(id)}/activity`),
  markDone: (id: string, run: string) => request('POST', `${c(id)}/runs/${run}/done`, {}),
};

let signingIn: Promise<void> | null = null;

/** The private link carries the key after "#key=". Trade it for a cookie, once, and take it out of the address bar. */
export function signInFromLink(): Promise<void> {
  signingIn ??= (async () => {
    const key = /^#key=(.+)$/.exec(location.hash)?.[1];
    if (!key) return;
    history.replaceState(null, '', `${location.pathname}#/`);
    await request('POST', '/sign-in', { key });
  })();
  return signingIn;
}

export const messageOf = (err: unknown): string => (err instanceof Error ? err.message : 'Something went wrong.');
