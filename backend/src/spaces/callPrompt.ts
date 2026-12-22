import { isOpen, pendingTry } from './hub.js';
import type { Match, SpaceHub } from './hub.js';
import type { Space } from './store.js';
import { freeFrom, instantOf, isFree, localNow } from './time.js';
import type { Member, Plan, Task } from './types.js';

const FINISHED_MS = 24 * 60 * 60_000;
const MAX_TASKS = 40;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** What the caller hears first. Huddle already knows who is calling, and what is open for them. */
export function callGreeting(hub: SpaceHub, callers: Match[]): string {
  const [first, ...others] = callers;
  if (!first) return '';
  const { space, member } = first;
  const hi = `Hi ${member.name}, it's Huddle.`;
  if (others.length > 0) return `${hi} Is this about ${list(callers.map((c) => c.space.info.name), 'or')}?`;
  if (member.status === 'invited') {
    return `${hi} ${hub.owner(space).name} invited you to "${space.info.name}", to share everyday tasks. Do you want to join?`;
  }
  const asked = [...space.tasks.values()].filter((t) => pendingTry(t)?.member === member.id);
  const [task] = asked;
  if (!task) return `${hi} What do you need?`;
  if (asked.length > 1) return `${hi} ${String(asked.length)} things are waiting for your answer. Shall we go through them, or do you need something else?`;
  return `${hi} ${hub.asker(space, task)} hopes you can do this${due(hub, space, task)}: ${task.title}. Can you?`;
}

interface CallState {
  match: Match | null;
  callers: Match[];
  about: string | null;
  greeting: string;
  /** Read out, and waiting for their yes. */
  waiting: { plan: Plan; request: string } | null;
}

/**
 * Written again each time, so Huddle always knows what is happening right now.
 * `decide` chooses an action. `speak` puts into words what that action did.
 */
export function callPrompt(hub: SpaceHub, step: 'decide' | 'speak', { match, callers, about, greeting, waiting }: CallState): string {
  const name = (match ?? callers[0])?.member.name ?? 'someone';
  const parts = [
    `You are Huddle, a friendly voice assistant on a phone call with ${name}. Huddle helps groups of people share everyday tasks: it asks people by text or phone, waits for their yes or no, and lets everyone know. It can't buy, pay, book, or call anyone outside the group, but it can ask someone in it to.

The call started with you saying: "${greeting}"
What ${name} says is a transcript and can have small mistakes. Guess what they meant from the names and tasks you know. People change their minds: the newest thing they said counts.`,
  ];
  if (!match) parts.push(`${name} is in more than one space: ${list(callers.map((c) => `"${c.space.info.name}"`), 'and')}. First find out which one this is about.`);
  else if (match.member.status === 'invited') {
    parts.push(
      `${hub.owner(match.space).name} invited ${name} to "${match.space.info.name}". They have not joined yet, so find out if they want to. Joining means Huddle may text them when something needs doing. They can stop any time by texting STOP. Until they join, you can't tell them about the people or tasks in it, or ask anyone for them.`,
    );
  } else parts.push(state(hub, step, match, about));
  parts.push(step === 'decide' ? DECIDE : SPEAK);
  if (match && waiting) parts.push(planWaits(hub, step, match.space, name, waiting));
  return parts.join('\n\n');
}

const DECIDE = `Choose the action for what they just said:
- plan_request: they need something that is not in the list of open tasks, like "I need someone to" or "can somebody". Choose it right away with all they said, even if details are missing. Don't ask who should do it, Huddle finds people. Also when they change a plan that has not started: send the whole new request, with everything that stays the same.
- start_plan: they said yes to the plan you read out.
- answer_task: they say if they will do an open task. "I can do that" or "I'll take it" is an offer to do it, so it is answer_task and never plan_request.
- arrived: they say they have got there for a task they are doing, like "I'm at Dad's now".
- answer_task with minutes: when they say yes and say how soon they will get there, put it in minutes.
- finish_task: they clearly say the work itself has happened, like "I've finished" or "I dropped him off". "Great", "perfect", "thanks" or "that's all" never mean that, and someone saying yes to a task doesn't either.
- ask_someone: they want someone else for a task in the list.
- cancel_task: they clearly say that one task they name isn't needed any more. Never for "everything".
- just_talk: questions (add it when they also ask something), small talk, anything unclear, anything Huddle can't do, and whenever someone may be hurt or in danger.
- hang_up: they said goodbye, like "that's all", "thanks, bye" or "no, I'm good", or it is a voicemail.`;

const SPEAK = `Now say your next words to them. The last tool result tells you what really happened.
- One or two short sentences, the way a person talks on the phone. Never a list, a heading, a symbol, an emoji or a task number.
- Say only what they need now. Don't greet them again, don't repeat what they already heard, and don't name other tasks unless they asked.
- If they ask what is open or left, name at most three of the open tasks, in one sentence, and nothing that is finished.
- Never say something was saved, changed or asked unless a tool result says so.
- Ask at most one question, and only if you need the answer. Say times like "6 PM".
- If they ask, say honestly that you are an AI assistant.
- If someone may be hurt or in danger, tell them to call their local emergency number right now, before anything else. Callers are all over the world, so don't name a number.`;

function planWaits(hub: SpaceHub, step: 'decide' | 'speak', space: Space, name: string, { plan, request }: { plan: Plan; request: string }): string {
  const what = `A plan is waiting for ${name}'s yes. It has NOT started and nobody was asked:\n${describePlan(hub, space, plan)}`;
  if (step === 'speak') return `${what}\nIf they asked about it, answer, then ask if you should go ahead. Never say that you are asking someone.`;
  return `${what}
It came from this request: "${request}"
So what they say now is most likely about this plan:
- A yes, in any words: start_plan.
- Any change, like another person, another time, or "no, let Sam do it": plan_request, with the request above rewritten to include the change.
- A question about it: just_talk.`;
}

/** The people and tasks, which only someone who joined may hear about. */
function state(hub: SpaceHub, step: 'decide' | 'speak', { space, member }: Match, about: string | null): string {
  const now = new Date();
  const today = new Intl.DateTimeFormat('en-US', { timeZone: space.info.timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(now);
  const people = [...space.members.values()].filter((m) => m.status !== 'declined');
  const isMine = (t: Task): boolean => t.requestedBy === member.id || t.holder === member.id || pendingTry(t)?.member === member.id;
  const all = [...space.tasks.values()];
  const open = all.filter(isOpen);
  const finished = all.filter((t) => t.status === 'done' && now.getTime() - Date.parse(t.doneAt ?? t.updatedAt) < FINISHED_MS);
  const shown = [...open.filter(isMine), ...open.filter((t) => !isMine(t)).reverse()].slice(0, MAX_TASKS);
  const lines = shown.map((t) => `- ${step === 'decide' ? `task ${String(t.code)}: ` : ''}${taskLine(hub, space, t)}`);
  const parts = [
    `The space is "${space.info.name}". There it is ${today}, ${hub.spokenClock(space, now)}.
People:
${people.map((m) => personLine(hub, space, m, m.id === member.id)).join('\n')}`,
    `Open tasks right now:
${lines.join('\n') || '- none'}`,
  ];
  // Only for answering questions: when choosing an action, it mistakes these for the thing they need.
  if (step === 'speak' && finished.length > 0) parts.push(`Already finished, so not open any more:\n${finished.slice(-8).map((t) => `- ${taskLine(hub, space, t)}`).join('\n')}`);
  const called = about ? space.tasks.get(about) : undefined;
  if (called) parts.push(`You called ${member.name} to ask about this task: "${called.title}"${step === 'decide' ? ` (task ${String(called.code)})` : ''}.`);
  return parts.join('\n\n');
}

function personLine(hub: SpaceHub, space: Space, m: Member, isCaller: boolean): string {
  const about = [m.relation, m.skills.length > 0 ? `good at ${m.skills.join(', ')}` : '', freeText(hub, space, m)];
  return `- ${m.name}${isCaller ? ' (the caller)' : ''}: ${about.filter(Boolean).join('; ')}`;
}

function freeText(hub: SpaceHub, space: Space, m: Member): string {
  const now = new Date();
  if (m.status === 'invited') return 'has not joined yet';
  if (isFree(m.hours, m.timeZone, now)) return 'can be asked now';
  const from = freeFrom(m.hours, m.timeZone, now);
  return from ? `can be asked from ${hub.spokenClock(space, from)}` : 'gave no hours';
}

/** One task and what is happening with it. */
export function taskLine(hub: SpaceHub, space: Space, task: Task): string {
  const nameOf = (id: string | null | undefined): string => space.members.get(id ?? '')?.name ?? 'someone';
  const status = {
    draft: `waiting for ${hub.owner(space).name} to approve it`,
    waiting: `nobody is asked yet: ${task.problem ?? 'waiting'}`,
    asking: `asked ${nameOf(pendingTry(task)?.member)}, who has not answered yet`,
    accepted: task.arrivedAt
      ? `${nameOf(task.holder)} said yes and is there now`
      : `${nameOf(task.holder)} said yes and is doing it${task.eta ? `, there by about ${hub.spokenClock(space, new Date(task.eta))}` : ''}`,
    stuck: `nobody has it: ${task.problem ?? 'nobody could'}`,
    done: `done by ${nameOf(task.doneBy)}${task.doneAt ? `, ${hub.spokenClock(space, new Date(task.doneAt))}` : ''}`,
    cancelled: 'dropped',
  }[task.status];
  const details = task.details ? ` (${task.details})` : '';
  return `"${task.title}"${details}${due(hub, space, task)}, for ${hub.asker(space, task)}: ${status}.`;
}

export function describePlan(hub: SpaceHub, space: Space, plan: Plan): string {
  const now = new Date();
  const lines = plan.steps.map((step, i) => {
    const people = step.people.flatMap((id) => space.members.get(id) ?? []);
    const at = step.due ? instantOf(space.info.timeZone, localNow(space.info.timeZone, now).date, step.due.time, step.due.day) : null;
    const [first] = people;
    return [
      `${String(i + 1)}. "${step.title}"${step.details ? ` (${step.details})` : ''}`,
      at ? `by ${hub.spokenClock(space, at)}` : '',
      `ask ${people.map((m) => m.name).join(', and if they can’t, ')}`,
      first && isLater(first, now) ? `${first.name} ${freeText(hub, space, first)}` : '',
      step.after.length > 0 ? `only after step ${list(step.after.map((a) => String(a + 1)), 'and')} is done` : '',
    ]
      .filter(Boolean)
      .join('; ');
  });
  const { repeat, notSupported } = plan;
  if (repeat) lines.push(`It repeats every ${list(repeat.days.map((d) => DAYS[d] ?? ''), 'and')} at ${repeat.time}.`);
  if (notSupported.length > 0) lines.push(`Huddle can't do this part, so tell them: ${notSupported.join('; ')}`);
  return lines.join('\n');
}

/** The plan as Huddle says it. Written here and not by the AI, so what they agree to is exactly what happens. */
export function sayPlan(hub: SpaceHub, space: Space, caller: Member, plan: Plan): string {
  const now = new Date();
  const sentences = plan.steps.map((step, i) => {
    const people = step.people.flatMap((id) => space.members.get(id) ?? []);
    const [first, ...others] = people;
    if (!first) return '';
    const at = step.due ? instantOf(space.info.timeZone, localNow(space.info.timeZone, now).date, step.due.time, step.due.day) : null;
    const isToday = at !== null && localNow(space.info.timeZone, at).date === localNow(space.info.timeZone, now).date;
    // Some titles already say when.
    const saysWhen = /\b(today|tonight|tomorrow|(sun|mon|tues|wednes|thurs|fri|satur)day|at \d)/i.test(step.title);
    const when = at && !saysWhen ? ` by ${hub.spokenClock(space, at)}${isToday ? ' today' : ''}` : '';
    const task = toCaller(step.title.charAt(0).toLowerCase() + step.title.slice(1), caller).replace(/[.!?]$/, '');
    const backup = others.length > 0 ? `, and if they can't, ${list(others.map((m) => (m.id === caller.id ? 'you' : m.name)), 'or')}` : '';
    const opening = step.after.length > 0 ? 'When that is done, ' : i > 0 ? 'Then ' : '';
    const later = isLater(first, now) ? ` ${first.name} ${freeText(hub, space, first)}.` : '';
    return first.id === caller.id ? `${opening}You ${task}${when}${backup}.` : `${opening}I'll ask ${first.name} to ${task}${when}${backup}.${later}`;
  });
  const { repeat, notSupported } = plan;
  if (repeat) sentences.push(`I'll do that every ${list(repeat.days.map((d) => DAYS[d] ?? ''), 'and')}.`);
  if (notSupported.length > 0) sentences.push(`I can't do this part: ${notSupported.join('; ').replace(/[.!?]$/, '')}.`);
  return `${sentences.join(' ')} Is that right?`;
}

/** What happens first, right after a plan started. */
export function sayStarted(hub: SpaceHub, space: Space, caller: Member, tasks: Task[]): string {
  const asked = tasks.flatMap((t) => space.members.get(pendingTry(t)?.member ?? '')?.name ?? []);
  const waiting = tasks.find((t) => t.status === 'waiting' && t.after.length === 0);
  const stuck = tasks.find((t) => t.status === 'stuck');
  if (asked.length > 0) return `Great, I'm asking ${list([...new Set(asked)], 'and')} now. I'll let you know when I hear back.`;
  if (waiting) {
    const first = waiting.people.flatMap((id) => space.members.get(id) ?? [])[0];
    return `OK, it's planned.${first ? ` ${first.name} ${freeText(hub, space, first)}, so I'll ask then.` : ''}`;
  }
  if (stuck) return `It's on the list, but I can't reach anyone for it right now. ${hub.owner(space).name} can choose someone on the Huddle page.`;
  return tasks.some((t) => t.holder === caller.id) ? "OK, it's on your list." : "OK, that's started.";
}

/** "Feed Bob's cat" is "Feed your cat" when Bob hears it. */
export function toCaller(text: string, caller: Member): string {
  const name = caller.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(?<![\\p{L}])${name}['’]s(?![\\p{L}])`, 'gu'), 'your').replace(new RegExp(`(?<![\\p{L}])${name}(?![\\p{L}])`, 'gu'), 'you');
}

const isLater = (m: Member, now: Date): boolean => !(m.status === 'joined' && isFree(m.hours, m.timeZone, now));

const due = (hub: SpaceHub, space: Space, task: Task): string => (task.due ? ` by ${hub.spokenClock(space, new Date(task.due))}` : '');

function list(items: string[], word: 'and' | 'or'): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${word} ${items.at(-1) ?? ''}`;
}
