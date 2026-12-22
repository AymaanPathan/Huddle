import { useEffect, useState } from 'react';
import type {
  Hours,
  InviteView,
  MemberView,
  Plan,
  PlanResult,
  PlanStep,
  Repeat,
  SpaceSummary,
  SpaceView,
  TaskView,
} from '../../../backend/src/spaces/types.js';
import { ApiError, messageOf, request } from '../lib/api';

export type {
  Hours,
  InviteView,
  MemberView,
  Message,
  Plan,
  PlanResult,
  PlanStep,
  Repeat,
  SpaceEvent,
  SpaceSummary,
  SpaceView,
  TaskView,
  Workflow,
} from '../../../backend/src/spaces/types.js';

export interface Details {
  name: string;
  phone: string;
  relation: string;
  skills: string[];
  hours: Hours | null;
  timeZone: string;
  allowCalls: boolean;
}

export interface WorkflowInput {
  name: string;
  prompt: string;
  steps: PlanStep[];
  repeat: Repeat | null;
}

export const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const spaces = {
  list: () => request<SpaceSummary[]>('GET', '/spaces'),
  create: (input: { name: string; live: boolean; phone: string }) =>
    request<{ id: string }>('POST', '/spaces', { ...input, timeZone: HERE }),
  demo: () => request<{ id: string }>('POST', '/spaces/demo', { timeZone: HERE }),
  invite: (token: string) => request<InviteView>('GET', `/invites/${encodeURIComponent(token)}`),
  join: (token: string, details: Partial<Details>) => request<{ id: string }>('POST', `/invites/${encodeURIComponent(token)}/join`, details),
  declineInvite: (token: string) => request('POST', `/invites/${encodeURIComponent(token)}/decline`, {}),
};

/** Everything that can be done in one space. Results arrive through the live view. */
export const actionsFor = (id: string) => {
  const at = `/spaces/${encodeURIComponent(id)}`;
  return {
    change: (patch: { name?: string; live?: boolean; autopilot?: boolean; autoplay?: boolean }) => request('PATCH', at, patch),
    remove: () => request('DELETE', at),
    addMember: (details: Details) => request<{ id: string }>('POST', `${at}/members`, details),
    saveMember: (member: string, patch: Partial<Details>) => request('PATCH', `${at}/members/${member}`, patch),
    removeMember: (member: string) => request('DELETE', `${at}/members/${member}`),
    invite: (member: string) => request('POST', `${at}/members/${member}/invite`),
    textAs: (member: string, text: string) => request('POST', `${at}/members/${member}/text`, { text }),
    ask: (text: string, asWorkflow = false) => request<PlanResult>('POST', `${at}/requests`, { text, asWorkflow }),
    addTask: (step: PlanStep) => request('POST', `${at}/tasks`, step),
    startPlan: (plan: string) => request('POST', `${at}/plans/${plan}/start`),
    dropPlan: (plan: string) => request('DELETE', `${at}/plans/${plan}`),
    answer: (task: string, as: string, answer: 'yes' | 'no' | 'silence', minutes = 0) => request('POST', `${at}/tasks/${task}/answer`, { as, answer, minutes }),
    done: (task: string, as: string) => request('POST', `${at}/tasks/${task}/done`, { as }),
    here: (task: string, as: string) => request('POST', `${at}/tasks/${task}/here`, { as }),
    askPerson: (task: string, member: string) => request('POST', `${at}/tasks/${task}/ask`, { member }),
    dropTask: (task: string) => request('DELETE', `${at}/tasks/${task}`),
    saveWorkflow: (workflow: string | null, input: WorkflowInput) =>
      workflow ? request<{ id: string }>('PUT', `${at}/workflows/${workflow}`, input) : request<{ id: string }>('POST', `${at}/workflows`, input),
    setWorkflow: (workflow: string, enabled: boolean) => request('PATCH', `${at}/workflows/${workflow}`, { enabled }),
    deleteWorkflow: (workflow: string) => request('DELETE', `${at}/workflows/${workflow}`),
    runWorkflow: (workflow: string) => request('POST', `${at}/workflows/${workflow}/run`),
  };
};
export type Actions = ReturnType<typeof actionsFor>;

/** The space, pushed by the server whenever anything changes. */
export function useSpace(id: string): { view: SpaceView | null; connected: boolean; gone: string | null } {
  const [view, setView] = useState<SpaceView | null>(null);
  const [connected, setConnected] = useState(false);
  const [gone, setGone] = useState<string | null>(null);

  useEffect(() => {
    let retry: number | undefined;
    let source: EventSource | null = null;
    const open = () => {
      source = new EventSource(`/api/spaces/${encodeURIComponent(id)}/live`);
      source.onopen = () => {
        setConnected(true);
      };
      source.onmessage = (event: MessageEvent<string>) => {
        setView(JSON.parse(event.data) as SpaceView);
      };
      source.addEventListener('gone', () => {
        source?.close();
        setGone('This space was deleted, or you were removed from it.');
      });
      source.onerror = () => {
        setConnected(false);
        // The browser retries a lost connection itself, but not a refused one.
        if (source?.readyState !== EventSource.CLOSED) return;
        request('GET', `/spaces/${encodeURIComponent(id)}`)
          .then(() => {
            retry = window.setTimeout(open, 1500);
          })
          .catch((err: unknown) => {
            if (err instanceof ApiError && err.status === 404) setGone(messageOf(err));
            else retry = window.setTimeout(open, 3000);
          });
      };
    };
    open();
    return () => {
      source?.close();
      window.clearTimeout(retry);
    };
  }, [id]);

  return { view, connected, gone };
}

// ── Reading the view ─────────────────────────────────────────

export const nameOf = (view: SpaceView, id: string | null): string => {
  if (id === view.me) return 'You';
  return view.members.find((m) => m.id === id)?.name ?? 'Someone who left';
};

/** The person being asked right now. */
export const askedOf = (task: TaskView): string | null => {
  const last = task.tries.at(-1);
  return task.status === 'asking' && last?.answer === null ? last.member : null;
};

export interface Sorted {
  /** Waiting for me: plans to approve, tasks nobody can do, questions to me, and what I said I'd do. */
  drafts: { id: string; title: string; tasks: TaskView[] }[];
  mine: TaskView[];
  moving: TaskView[];
  later: TaskView[];
  done: TaskView[];
}

export function sortTasks(view: SpaceView): Sorted {
  const sorted: Sorted = { drafts: [], mine: [], moving: [], later: [], done: [] };
  for (const task of view.tasks) {
    if (task.status === 'draft') {
      const plan = sorted.drafts.find((d) => d.id === task.plan.id);
      if (plan) plan.tasks.push(task);
      else sorted.drafts.push({ ...task.plan, tasks: [task] });
    } else if (task.status === 'done') sorted.done.push(task);
    else if (task.holder === view.me || askedOf(task) === view.me) sorted.mine.push(task);
    else if (task.status === 'stuck' && (view.isOwner || task.requestedBy === view.me)) sorted.mine.push(task);
    else if (task.status === 'waiting') sorted.later.push(task);
    else sorted.moving.push(task);
  }
  sorted.done.sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));
  sorted.moving.sort((a, b) => Number(b.late) - Number(a.late) || (a.due ?? '9').localeCompare(b.due ?? '9'));
  return sorted;
}

export type Mood = 'calling' | 'invited' | 'declined' | 'late' | 'asking' | 'doing' | 'free' | 'away';

/** What Huddle knows about someone right now. Only from their answers and the hours they gave. */
export function moodOf(view: SpaceView, member: MemberView): { mood: Mood; line: string; tasks: TaskView[] } {
  const tasks = view.tasks.filter((t) => t.status !== 'done' && (t.holder === member.id || askedOf(t) === member.id));
  if (view.onCall.includes(member.id)) return { mood: 'calling', line: 'Talking with Huddle', tasks };
  if (member.status === 'invited') return { mood: 'invited', line: 'Invited, no answer yet', tasks };
  if (member.status === 'declined') return { mood: 'declined', line: 'Said no to joining', tasks };
  const doing = tasks.filter((t) => t.status === 'accepted');
  const asked = tasks.filter((t) => t.status === 'asking');
  if (doing.some((t) => t.late)) return { mood: 'late', line: 'Something is late', tasks };
  if (asked.length > 0) return { mood: 'asking', line: 'Asked, no answer yet', tasks };
  if (doing.length > 0) return { mood: 'doing', line: doing.length === 1 ? 'Doing one task' : `Doing ${doing.length} tasks`, tasks };
  if (member.available) return { mood: 'free', line: 'Can be asked now', tasks };
  return {
    mood: 'away',
    line: member.availableFrom ? `Can be asked from ${clock(member.availableFrom, view.timeZone)}` : 'No hours given',
    tasks,
  };
}

// ── Words for times ──────────────────────────────────────────

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** Monday first. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

const dayKey = (at: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);

/** "18:30" today, "tomorrow 18:30", or "Tue 18:30". */
export function clock(iso: string, timeZone: string, now = new Date()): string {
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' }).format(at);
  const day = dayKey(at, timeZone);
  if (day === dayKey(now, timeZone)) return time;
  if (day === dayKey(new Date(now.getTime() + 86_400_000), timeZone)) return `tomorrow ${time}`;
  if (day === dayKey(new Date(now.getTime() - 86_400_000), timeZone)) return `yesterday ${time}`;
  return `${new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(at)} ${time}`;
}

export function daysText(days: readonly number[]): string {
  const set = new Set(days);
  if (set.size === 7) return 'Every day';
  if (set.size === 5 && !set.has(0) && !set.has(6)) return 'Weekdays';
  if (set.size === 2 && set.has(0) && set.has(6)) return 'Weekends';
  return WEEK.filter((d) => set.has(d)).map((d) => DAYS[d]).join(', ');
}

export const hoursText = (hours: Hours | null): string => (hours ? `${daysText(hours.days)}, ${hours.from} to ${hours.to}` : 'Any time');
export const repeatText = (repeat: Repeat | null): string => (repeat ? `${daysText(repeat.days)} at ${repeat.time}` : 'Only when someone starts it');

export const planFrom = (plan: Plan, prompt: string): WorkflowInput => ({ name: plan.title, prompt, steps: plan.steps, repeat: plan.repeat });
