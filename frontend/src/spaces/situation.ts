import { askedOf } from './data';
import type { MemberView, Message, SpaceEvent, SpaceView, TaskView } from './data';

// What the live screen shows, worked out only from what really happened: the request, who Huddle
// called or texted, what they answered, when they said they would get there and when they said
// they were there. Nothing is guessed, so the screen and the calls can never disagree.

/** The steps every request goes through, in order. */
export const STEPS = ['Asked', 'Finding help', 'On the way', 'There', 'Sorted'] as const;

export interface Situation {
  id: string;
  title: string;
  /** The request in the words of whoever asked. */
  ask: string | null;
  from: string | null;
  startedAt: string;
  tasks: TaskView[];
  /** Index in STEPS that every task has reached. */
  step: number;
  /** Waiting for the owner to approve the plan. */
  draft: boolean;
  /** Nobody could do a part of it, so a person has to decide. */
  stuck: boolean;
  open: boolean;
  /** Words for where it stands, e.g. "Bob is on the way". */
  status: string;
}

export type Kind =
  | 'needs'
  | 'on-call'
  | 'ringing'
  | 'texted'
  | 'coming'
  | 'there'
  | 'yes'
  | 'done'
  | 'no'
  | 'silent'
  | 'next'
  | 'free'
  | 'busy'
  | 'invited';

export interface PersonState {
  kind: Kind;
  /** One short line, e.g. "On the way · 6 min". */
  line: string;
  /** The last thing they said in this situation, in their own words. */
  quote: string | null;
  quoteAt: string | null;
  task: TaskView | null;
  eta: string | null;
  /** When they said yes, to show how far along the way they are. */
  since: string | null;
  /** Takes part in the situation shown. */
  involved: boolean;
}

const OPEN = new Set<TaskView['status']>(['draft', 'waiting', 'asking', 'accepted', 'stuck']);
export const isOpenTask = (t: TaskView): boolean => OPEN.has(t.status);
/** Finished situations stay on screen for a while, so you see how it ended. */
const DONE_SHOWN_MS = 3 * 60 * 60_000;

function stepOf(task: TaskView): number {
  if (task.status === 'done' || task.status === 'cancelled') return 4;
  if (task.status === 'accepted') return task.arrivedAt ? 3 : 2;
  if (task.status === 'draft') return 0;
  return 1;
}

export function situations(view: SpaceView, now: Date): Situation[] {
  const plans = new Map<string, TaskView[]>();
  for (const task of view.tasks) plans.set(task.plan.id, [...(plans.get(task.plan.id) ?? []), task]);
  const list: Situation[] = [];
  for (const [id, tasks] of plans) {
    const live = tasks.filter((t) => t.status !== 'cancelled');
    if (live.length === 0) continue;
    const open = live.some(isOpenTask);
    const lastDone = Math.max(...live.map((t) => Date.parse(t.doneAt ?? t.updatedAt)));
    if (!open && now.getTime() - lastDone > DONE_SHOWN_MS) continue;
    const first = live.reduce((a, b) => (a.createdAt < b.createdAt ? a : b));
    const step = Math.min(...live.map(stepOf));
    const situation: Situation = {
      id,
      title: first.plan.title,
      ask: first.plan.ask ?? null,
      from: first.requestedBy,
      startedAt: first.createdAt,
      tasks: live.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.code - b.code),
      step,
      draft: live.some((t) => t.status === 'draft'),
      stuck: live.some((t) => t.status === 'stuck'),
      open,
      status: '',
    };
    situation.status = statusOf(view, situation, now);
    list.push(situation);
  }
  // Whatever is moving right now first, then what needs a person, then the newest.
  const weight = (s: Situation): number => {
    if (!s.open) return 0;
    if (s.tasks.some((t) => askedOf(t) !== null || (t.status === 'accepted' && !t.arrivedAt && Boolean(t.eta)))) return 4;
    if (s.tasks.some((t) => t.status === 'accepted')) return 3;
    return s.stuck || s.draft ? 2 : 1;
  };
  return list.sort((a, b) => weight(b) - weight(a) || b.startedAt.localeCompare(a.startedAt));
}

const nameIn = (view: SpaceView, id: string | null | undefined): string =>
  id === view.me ? 'You' : (view.members.find((m) => m.id === id)?.name ?? 'Someone');

export function minutesLeft(eta: string, now: Date): number {
  return Math.max(0, Math.ceil((Date.parse(eta) - now.getTime()) / 60_000));
}

function etaText(eta: string, now: Date): string {
  const left = Date.parse(eta) - now.getTime();
  if (left <= 0) return 'due there now';
  if (left < 60_000) return 'under a minute away';
  return `about ${String(Math.ceil(left / 60_000))} min away`;
}

function statusOf(view: SpaceView, s: Situation, now: Date): string {
  if (s.draft) return view.isOwner ? 'Waiting for you to approve the plan' : 'Waiting for the plan to be approved';
  if (!s.open) return 'Sorted';
  const stuck = s.tasks.find((t) => t.status === 'stuck');
  if (stuck) return `Nobody could ${lower(stuck.title)} yet`;
  const asking = s.tasks.find((t) => askedOf(t));
  if (asking) {
    const who = nameIn(view, askedOf(asking));
    const onCall = view.onCall.includes(askedOf(asking) ?? '');
    const channel = asking.tries.at(-1)?.channel;
    return onCall ? `Huddle is talking with ${who}` : channel === 'call' ? `Huddle is calling ${who}` : `Huddle texted ${who}, waiting for a reply`;
  }
  const coming = s.tasks.find((t) => t.status === 'accepted' && !t.arrivedAt);
  if (coming) return `${nameIn(view, coming.holder)} is on the way${coming.eta ? `, ${etaText(coming.eta, now)}` : ''}`;
  const there = s.tasks.find((t) => t.status === 'accepted' && t.arrivedAt);
  if (there) return `${nameIn(view, there.holder)} is there`;
  const waiting = s.tasks.find((t) => t.status === 'waiting');
  if (waiting) return waiting.problem ?? 'Waiting for the right moment to ask';
  return 'Under way';
}

const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
const short = (text: string, max = 110): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** The last thing someone said themselves, after `since`. */
function lastSaid(view: SpaceView, member: string, since: string): Message | null {
  for (let i = view.messages.length - 1; i >= 0; i--) {
    const m = view.messages[i];
    if (m?.memberId !== member || m.from !== 'member') continue;
    if (m.at < since) return null;
    return m;
  }
  return null;
}

const RANK: Kind[] = ['on-call', 'ringing', 'texted', 'there', 'coming', 'yes', 'done', 'needs', 'no', 'silent', 'next', 'invited', 'busy', 'free'];

/** Where one person stands in the situation shown, or in general when nothing is going on. */
export function stateOf(view: SpaceView, member: MemberView, s: Situation | null, now: Date): PersonState {
  const states: PersonState[] = [];
  const base = { quote: null, quoteAt: null, task: null, eta: null, since: null, involved: true };
  const onCall = view.onCall.includes(member.id);
  if (s) {
    const since = new Date(Date.parse(s.startedAt) - 60_000).toISOString();
    for (const task of s.tasks) {
      const own = task.tries.filter((t) => t.member === member.id);
      const last = own.at(-1);
      if (task.holder === member.id && task.status === 'accepted') {
        const yesAt = last?.at ?? task.updatedAt;
        if (task.arrivedAt) states.push({ ...base, kind: 'there', line: 'There now', task, since: yesAt });
        else if (task.eta) states.push({ ...base, kind: 'coming', line: `On the way · ${etaText(task.eta, now)}`, task, eta: task.eta, since: yesAt });
        else states.push({ ...base, kind: 'yes', line: `Said yes to ${lower(task.title)}`, task, since: yesAt });
      } else if (task.status === 'done' && task.doneBy === member.id) {
        states.push({ ...base, kind: 'done', line: `Did ${lower(task.title)}`, task });
      } else if (askedOf(task) === member.id) {
        const channel = last?.channel;
        if (channel === 'call') states.push({ ...base, kind: onCall ? 'on-call' : 'ringing', line: onCall ? 'Talking with Huddle' : 'Huddle is calling…', task });
        else states.push({ ...base, kind: 'texted', line: 'Texted · waiting for a reply', task });
      } else if (last?.answer === 'no') {
        states.push({ ...base, kind: 'no', line: 'Said no', task });
      } else if (last?.answer === 'silence' || last?.answer === 'failed') {
        states.push({ ...base, kind: 'silent', line: last.answer === 'failed' ? 'Couldn’t be reached' : 'Didn’t answer', task });
      } else if (!last && isOpenTask(task) && task.people.includes(member.id) && task.status !== 'draft') {
        const order = task.people.filter((id) => !task.tries.some((t) => t.member === id)).indexOf(member.id);
        states.push({ ...base, kind: 'next', line: order === 0 ? 'Next to ask if needed' : 'Backup if needed', task });
      } else if (task.status === 'draft' && task.people.includes(member.id)) {
        states.push({ ...base, kind: 'next', line: 'In the plan', task });
      }
    }
    if (member.id === s.from) {
      states.push({ ...base, kind: onCall ? 'on-call' : 'needs', line: onCall ? 'On the phone with Huddle' : 'Asked for help', quote: s.ask ? short(s.ask) : null, quoteAt: s.startedAt });
    }
    if (onCall && !states.some((x) => x.kind === 'on-call')) states.push({ ...base, kind: 'on-call', line: 'Talking with Huddle' });
    states.sort((a, b) => RANK.indexOf(a.kind) - RANK.indexOf(b.kind));
    const best = states[0];
    if (best) {
      const said = lastSaid(view, member.id, since);
      if (said && !(best.kind === 'needs' && best.quote)) return { ...best, quote: short(said.text), quoteAt: said.at };
      return best;
    }
  }
  const outside = { ...base, involved: s === null };
  if (onCall) return { ...outside, kind: 'on-call', line: 'Talking with Huddle', involved: true };
  if (member.status === 'invited') return { ...outside, kind: 'invited', line: 'Invited, hasn’t joined yet' };
  if (member.status === 'declined') return { ...outside, kind: 'invited', line: 'Said no to joining' };
  if (!s) {
    const doing = view.tasks.find((t) => t.holder === member.id && t.status === 'accepted');
    if (doing) return { ...outside, kind: doing.arrivedAt ? 'there' : 'yes', line: `Doing: ${lower(doing.title)}`, task: doing };
    const asked = view.tasks.find((t) => askedOf(t) === member.id);
    if (asked) return { ...outside, kind: 'texted', line: `Asked: ${lower(asked.title)}`, task: asked };
  }
  if (member.available) return { ...outside, kind: 'free', line: s ? 'Not needed' : 'Free now' };
  return { ...outside, kind: 'busy', line: member.availableFrom ? `Free from ${clockIn(member.availableFrom, view.timeZone)}` : 'No hours given' };
}

const clockIn = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** What was said with one person during a situation, oldest first. */
export function conversation(view: SpaceView, member: string, s: Situation | null): Message[] {
  const since = s ? new Date(Date.parse(s.startedAt) - 5 * 60_000).toISOString() : '';
  const codes = new Set(s?.tasks.map((t) => String(t.code)));
  // Texts about other requests carry their own number, like "Reply YES 12".
  const aboutOther = (text: string): boolean => {
    const code = /\b(?:YES|NO|DONE) (\d+)\b/.exec(text)?.[1];
    return s !== null && code !== undefined && !codes.has(code);
  };
  const otherTitles = view.tasks.filter((t) => !s?.tasks.includes(t)).map((t) => t.title);
  const aboutOtherDone = (text: string): boolean => s !== null && otherTitles.some((title) => text.includes(title));
  return view.messages.filter((m) => m.memberId === member && m.at >= since && !aboutOther(m.text) && !aboutOtherDone(m.text)).slice(-40);
}

/** What happened in a situation, in plain sentences, oldest first. */
export function storyOf(view: SpaceView, s: Situation): SpaceEvent[] {
  const ids = new Set(s.tasks.map((t) => t.id));
  const start = Date.parse(s.startedAt);
  return view.events
    .filter((e) => (e.taskId !== null && ids.has(e.taskId)) || (e.type === 'request' && e.memberId === s.from && Math.abs(Date.parse(e.at) - start) < 120_000))
    .sort((a, b) => a.id - b.id);
}

/** Whose conversation to show by itself: whoever Huddle is talking with, or about to. */
export function focusOf(view: SpaceView, s: Situation | null, states: Map<string, PersonState>): string | null {
  for (const kind of ['on-call', 'ringing', 'texted', 'coming', 'there', 'yes', 'needs'] as const) {
    for (const member of view.members) if (states.get(member.id)?.kind === kind && states.get(member.id)?.involved) return member.id;
  }
  return s?.from ?? null;
}
