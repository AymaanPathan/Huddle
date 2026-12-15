import { z } from 'zod';
import type { AiProvider, AssistantMessage, ChatMessage, ToolDefinition } from '../ai/providers/types.js';
import type { Contact, Family } from '../family/family.js';
import { CarePlanSchema, planProblems } from './plan.js';
import type { CarePlan } from './plan.js';

// The AI only says what changes. Everything else is kept by code, so adding a
// reminder can never make it forget the emergency rule.
const ChangesSchema = z.object({
  title: z.string().describe('A short name for this workflow, 2 to 5 words, e.g. "Falls and emergencies".'),
  removeRules: z.array(z.number().int()).describe('Numbers of current rules to delete or replace. [] if none.'),
  addRules: CarePlanSchema.shape.rules.describe('New rules, and the new version of each rule being replaced.'),
  removeQuietHours: z.array(z.string()).describe('Contact ids whose quiet hours should end. [] if none.'),
  setQuietHours: CarePlanSchema.shape.quietHours.describe('New or changed quiet hours only. [] if none.'),
  notSupported: z.array(z.string()).describe('Parts of the request this plan format cannot express, in plain words. [] if none.'),
});

const DRAFT_TOOL: ToolDefinition = {
  name: 'save_workflow',
  description: 'Submit the workflow for the family to check and confirm.',
  schema: { ...z.toJSONSchema(ChangesSchema, { io: 'input' }), type: 'object' },
};

const MAX_ATTEMPTS = 3;

export interface PlanDraft {
  title: string;
  plan: CarePlan;
  notSupported: string[];
}

/** Turns a family member's plain words into a structured care plan. Nothing is saved here. */
export async function draftPlan(
  provider: AiProvider,
  family: Family,
  author: Contact | null,
  current: CarePlan | null,
  request: string,
): Promise<PlanDraft> {
  const messages: ChatMessage[] = [{ role: 'user', text: request }];

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let message: AssistantMessage;
    try {
      ({ message } = await provider.complete({
        system: plannerPrompt(family, author, current),
        messages,
        tools: [DRAFT_TOOL],
        allowTools: true,
        maxTokens: 5000,
        signal: AbortSignal.timeout(60_000),
        onText: () => undefined,
      }));
    } catch (err) {
      if (!isRejectedToolCall(err)) throw err;
      messages.push({ role: 'user', text: `${DRAFT_TOOL.name} was rejected. Fix this and call it again: ${err.message}` });
      continue;
    }

    const call = message.toolCalls[0];
    if (!call) {
      if (message.text.trim()) messages.push(message);
      messages.push({ role: 'user', text: `Submit the changes by calling ${DRAFT_TOOL.name}.` });
      continue;
    }

    const parsed = ChangesSchema.safeParse(call.input);
    let problems: string[];
    if (parsed.success) {
      const plan = applyChanges(current, parsed.data);
      problems = planProblems(plan, family);
      if (problems.length === 0) return { title: parsed.data.title.trim().slice(0, 60) || 'Workflow', plan, notSupported: parsed.data.notSupported };
    } else {
      problems = [z.prettifyError(parsed.error)];
    }
    messages.push(message, {
      role: 'tool',
      results: message.toolCalls.map((c) => ({
        callId: c.id,
        isError: true,
        content: `The plan has mistakes. Fix them and call ${DRAFT_TOOL.name} again:\n${problems.join('\n')}`,
      })),
    });
  }
  throw new Error('The AI could not turn that into a workflow. Try shorter, simpler sentences.');
}

function applyChanges(current: CarePlan | null, changes: z.infer<typeof ChangesSchema>): CarePlan {
  const { removeRules, addRules, removeQuietHours, setQuietHours } = changes;
  const replaced = new Set([...removeQuietHours, ...setQuietHours.map((q) => q.contact)]);
  const added = addRules.map((rule) => ({
    ...rule,
    do: { ...rule.do, ring: rule.do.ring.filter((group) => group.contacts.length > 0) },
  }));
  return {
    rules: [...(current?.rules ?? []).filter((_, i) => !removeRules.includes(i + 1)), ...added],
    quietHours: [...(current?.quietHours ?? []).filter((q) => !replaced.has(q.contact)), ...setQuietHours],
  };
}

/** Groq checks tool calls itself and fails the request if the model got the format wrong. */
function isRejectedToolCall(err: unknown): err is Error {
  return err instanceof Error && 'code' in err && err.code === 'tool_use_failed';
}

function plannerPrompt(family: Family, author: Contact | null, current: CarePlan | null): string {
  const contacts = family.contacts
    .map(
      (c) =>
        `- id "${c.id}": ${c.name}, ${c.relation}, lives in ${c.city} (${c.timeZone})${c.skills.length > 0 ? `, helps with: ${c.skills.join(', ')}` : ''}${c.job ? `, job: ${c.job}` : ''}`,
    )
    .join('\n');
  const writer = author
    ? `The person writing is ${author.name} (id "${author.id}"). "Me" and "I" mean ${author.name}.`
    : 'The writer did not say who they are. If the request says "me" or "I", put that part in notSupported.';
  const rules = current?.rules.map((r, i) => `${i + 1}. ${JSON.stringify(r)}`).join('\n') ?? 'none yet';
  return `You turn a family's plain words into one workflow: the rules Huddle follows for ${family.parent.name} (called ${family.parent.address}, Papa, Dad, Mom or similar), who lives alone in ${family.parent.city}.

Contacts:
${contacts}

${writer}

This workflow's current rules, by number (none when it is new):
${rules}
Current quiet hours: ${JSON.stringify(current?.quietHours ?? [])}

Rules:
- Call ${DRAFT_TOOL.name} once with ONLY what the request changes, and a short title for the whole workflow. Everything you don't mention stays as it is.
- To change an existing rule, put its number in removeRules and its full new version in addRules. Only remove a rule the request changes or asks to stop.
- Go through the request sentence by sentence. Every part must end up in a rule, in quiet hours or in notSupported. Never leave a part out silently.
- Only include what the family asked for. Never invent contacts, times or rules. Put anything you cannot express in notSupported.
- People called "together" or "at the same time" go in one ring group. "First X, then Y" means separate groups. Ring for 30 seconds unless told otherwise.
- Everyday needs (medicine, ride, bill, doctor_visit, errand, lonely) are one rule each. "Rides and pickups to X" is always three rules: ride, errand and medicine. "Money things to X" is a bill rule.
- "Not at night" about an everyday need is a quietHours entry too. Use call_last for emergencies there, unless that contact already has quiet hours or the request says something about emergencies.
- "If it's night, don't call me, just text" is a quietHours entry with text_only. "Only call me if nobody else answers" at night is call_last. Night is 23:00 to 07:00 unless told otherwise. When someone has quiet hours, still put them in a ring group, so they are called during the day.
- Everyone not in charge is texted automatically, so "text the others" needs nothing extra.
- Unless told otherwise: tries 2 and minutesBetweenTries 10 for calls to the parent, tries 1 for other rules, days "any", forDays null.
- check_in and medicine_reminder are calls to the parent, and are supported. Their ring is []. Unless told otherwise, an unanswered check_in is ifNoAnswer start_emergency.
- "treat it as an emergency" is ifNoAnswer start_emergency, which uses the emergency rule.`;
}
