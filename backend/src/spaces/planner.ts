import { z } from 'zod';
import type { AiProvider, AssistantMessage, ChatMessage, ToolDefinition } from '../ai/providers/types.js';
import type { SpaceHub } from './hub.js';
import type { Space } from './store.js';
import { instantOf, isFree, localNow, toMinutes } from './time.js';
import type { Member, Plan, PlanStep, Repeat } from './types.js';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX_ATTEMPTS = 3;

export const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 18:30.');
const RepeatSchema = z.object({ days: z.array(z.number().int().min(0).max(6)).min(1), time: TimeSchema });

/** A plan as the page sends it: `after` counts from 0. */
export const StepSchema = z.object({
  title: z.string().trim().min(1, 'Say what has to be done.').max(120),
  details: z.string().trim().max(400).default(''),
  skill: z.string().trim().max(60).default(''),
  people: z.array(z.string()).min(1, 'Choose who to ask.').max(20),
  due: z.object({ day: z.number().int().min(0).max(60), time: TimeSchema }).nullable().default(null),
  after: z.array(z.number().int().min(0)).default([]),
  at: z.object({ x: z.number(), y: z.number() }).optional(),
});
export const WorkflowSchema = z.object({
  name: z.string().trim().min(1, 'Give it a name.').max(60),
  prompt: z.string().max(4000).default(''),
  steps: z.array(StepSchema).min(1).max(12),
  repeat: RepeatSchema.nullable().default(null),
});

// The AI counts steps from 1 and uses people's short ids, which it copies more reliably.
const AiPlanSchema = z.object({
  title: z.string().describe('Short name of the whole thing, 2 to 6 words.'),
  steps: z
    .array(
      z.object({
        title: z.string().describe('What one person has to do, as an instruction, e.g. "Drive Dad to the dentist".'),
        details: z.string().describe('Facts from the request that person needs. "" if none.'),
        skill: z.string().describe('What it takes, one or two words, e.g. "driving". "" if anyone can.'),
        people: z.array(z.string()).describe('Ids of who to ask, best first. The next one is asked if the first says no.'),
        dueInDays: z.number().int().nullable().describe('0 is the day it starts, 1 the day after. null if no deadline was given.'),
        dueTime: z.string().nullable().describe('Local 24-hour time "HH:MM". null if no deadline was given.'),
        after: z.array(z.number().int()).describe('Numbers of earlier steps that must be done first, counted from 1. [] if none.'),
      }),
    )
    .describe('One step per person-sized job, in order.'),
  repeat: z
    .object({ days: z.array(z.number().int()).describe('0 is Sunday, 6 is Saturday.'), time: z.string().describe('"HH:MM"') })
    .nullable()
    .describe('Only if the request says it repeats, e.g. "every Tuesday at 7pm". Otherwise null.'),
  notSupported: z.array(z.string()).describe('Parts of the request that are not in the steps, in plain words. [] if none.'),
});

const TOOL: ToolDefinition = {
  name: 'save_plan',
  description: 'Submit the plan.',
  schema: { ...z.toJSONSchema(AiPlanSchema, { io: 'input' }), type: 'object' },
};

/** Turns someone's words into a plan. Nothing is saved here. */
export async function planRequest(
  provider: AiProvider,
  hub: SpaceHub,
  space: Space,
  by: Member,
  request: string,
  now = new Date(),
): Promise<Plan> {
  const people = [...space.members.values()].filter((m) => m.status !== 'declined');
  const shortIds = new Map(people.map((m, i) => [`p${String(i + 1)}`, m.id]));
  const messages: ChatMessage[] = [{ role: 'user', text: request }];

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let message: AssistantMessage;
    try {
      ({ message } = await provider.complete({
        system: prompt(space, people, by, now),
        messages,
        tools: [TOOL],
        allowTools: true,
        maxTokens: 4000,
        signal: AbortSignal.timeout(45_000),
        onText: () => undefined,
      }));
    } catch (err) {
      // Groq checks tool calls itself and fails the request if the format is wrong.
      if (!(err instanceof Error && 'code' in err && err.code === 'tool_use_failed')) throw err;
      messages.push({ role: 'user', text: `${TOOL.name} was rejected. Fix this and call it again: ${err.message}` });
      continue;
    }
    const call = message.toolCalls[0];
    if (!call) {
      if (message.text.trim()) messages.push(message);
      messages.push({ role: 'user', text: `Submit the plan by calling ${TOOL.name}.` });
      continue;
    }
    const parsed = AiPlanSchema.safeParse(tidy(call.input));
    let problems: string[];
    if (parsed.success) {
      const result = toPlan(parsed.data, shortIds, space.info.timeZone, now);
      problems = result.plan ? hub.planProblems(space, result.plan) : result.problems;
      if (result.plan && (problems.length === 0 || result.plan.steps.length === 0)) return result.plan;
    } else {
      problems = [z.prettifyError(parsed.error)];
    }
    messages.push(message, {
      role: 'tool',
      results: message.toolCalls.map((c) => ({
        callId: c.id,
        isError: true,
        content: `The plan has mistakes. Fix them and call ${TOOL.name} again:\n${problems.join('\n')}`,
      })),
    });
  }
  throw new Error('no usable plan');
}

/** Some AIs write "None" instead of null, or send an object as text, and repeat it when corrected. */
function tidy(value: unknown): unknown {
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^(none|null)$/i.test(text)) return null;
    if (!/^[[{]/.test(text)) return value;
    try {
      return tidy(JSON.parse(text));
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map(tidy);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, tidy(v) ?? (TEXT_FIELDS.has(key) ? '' : null)]));
}
const TEXT_FIELDS = new Set(['title', 'details', 'skill']);

/** A day without a time means by that evening. */
const EVENING = '20:00';

function toPlan(
  ai: z.infer<typeof AiPlanSchema>,
  shortIds: Map<string, string>,
  timeZone: string,
  now: Date,
): { plan: Plan | null; problems: string[] } {
  const problems: string[] = [];
  const left = [...ai.notSupported];
  const dueOf = ({ dueInDays, dueTime, title }: (typeof ai.steps)[number]): PlanStep['due'] => {
    const day = dueInDays ?? 0;
    const time = dueTime ?? (day > 0 ? EVENING : null);
    if (time === null || !TimeSchema.safeParse(time).success) return time === null ? null : { day, time };
    if (ai.repeat) return day === 0 && toMinutes(time) <= toMinutes(ai.repeat.time) ? null : { day, time };
    if (instantOf(timeZone, localNow(timeZone, now).date, time, day) > now) return { day, time };
    left.push(`The deadline for "${title}", because ${time} has already passed`);
    return null;
  };
  const steps = ai.steps.map((s, i): PlanStep => {
    const people = s.people.flatMap((id) => {
      const real = shortIds.get(id);
      if (!real) problems.push(`Step ${String(i + 1)}: there is no person with id "${id}".`);
      return real ?? [];
    });
    const step = {
      title: s.title.slice(0, 120),
      details: s.details.slice(0, 400),
      skill: s.skill.slice(0, 60),
      people,
      due: dueOf(s),
      after: s.after.map((n) => n - 1),
    };
    const checked = StepSchema.safeParse(step);
    if (!checked.success) problems.push(`Step ${String(i + 1)}: ${z.prettifyError(checked.error)}`);
    return step;
  });
  let repeat: Repeat | null = null;
  if (ai.repeat) {
    const checked = RepeatSchema.safeParse(ai.repeat);
    if (checked.success) repeat = checked.data;
    else problems.push(`repeat: ${z.prettifyError(checked.error)}`);
  }
  if (problems.length > 0) return { plan: null, problems };
  return { plan: { title: ai.title.trim().slice(0, 60) || 'New plan', steps, repeat, notSupported: left }, problems };
}

function prompt(space: Space, people: Member[], by: Member, now: Date): string {
  const here = localNow(space.info.timeZone, now);
  const list = people.map((m, i) => {
    const hours = m.hours
      ? `can help ${m.hours.days.map((d) => DAY_NAMES[d]?.slice(0, 3)).join(', ')} ${m.hours.from} to ${m.hours.to} (${m.timeZone})`
      : 'can help any time';
    const free = m.status === 'invited' ? 'has not joined yet' : isFree(m.hours, m.timeZone, now) ? 'free now' : 'not free now';
    return `- id "p${String(i + 1)}": ${m.name}${m.relation ? `, ${m.relation}` : ''}; good at: ${m.skills.join(', ') || 'not said'}; ${hours}; ${free}`;
  });
  return `You turn one request into a plan for Huddle. Huddle asks people by text or phone, waits for yes or no, and tracks what is done. It cannot buy, pay, book or call anyone outside this list. It can only ask these people to do things.

People in "${space.info.name}":
${list.join('\n')}

The request is from ${by.name} (id "p${String(people.indexOf(by) + 1)}"). "Me" and "I" mean ${by.name}.
Now it is ${DAY_NAMES[here.day] ?? ''} ${here.date}, ${here.time} (${space.info.timeZone}).

Rules:
- Call ${TOOL.name} once. Use as few steps as possible: one step is one job for one person. Do not add steps nobody asked for, such as "confirm" or "let everyone know".
- If the request names people, ask exactly them, in that order. "Bob, or Jack if he can't" is people [Bob, Jack] in one step, not two steps.
- If it names nobody, choose people whose skills and hours fit, best first, and up to two others as backup. Prefer people who are free when it is needed.
- Never ask the person the help is for, or ${by.name}, unless the request says they will do it.
- Use "after" only when a step really cannot start before another is done.
- Only give a deadline that the request gives. "Tonight" is 20:00, "this afternoon" 17:00, "in the morning" 10:00.
- If the request repeats, set repeat to when Huddle should start asking, and count dueInDays from that day.
- Put anything you cannot turn into a step in notSupported. Never leave something out silently. If nothing fits these people, return no steps.`;
}
