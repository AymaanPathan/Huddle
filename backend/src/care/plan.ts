import { z } from 'zod';
import { findContact, nameList } from '../family/family.js';
import type { Contact, Family } from '../family/family.js';
import { isWithin, localTime } from './time.js';

// A care plan is a list of rules, each with the same three parts:
// WHEN it starts, what to CHECK, and what to DO.

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use 24-hour HH:MM');
const ContactIds = z.array(z.string());

export const RuleSchema = z.object({
  when: z.object({
    trigger: z
      .enum(['emergency', 'medical', 'wants_to_talk', 'check_in', 'medicine_reminder'])
      .describe('emergency = fall, hurt or needs help. medical = chest pain, breathing trouble, very sick.'),
    times: z.array(Time).describe("check_in and medicine_reminder only: call times in the parent's time zone. Otherwise []."),
    forDays: z.number().int().min(1).max(365).nullable().describe('Stop after this many days; null = no end.'),
  }),
  check: z.object({
    days: z.enum(['any', 'weekdays', 'weekends']),
    person: z.string().nullable().describe('wants_to_talk only: contact id the rule is about; null = anyone.'),
    tries: z.number().int().min(1).max(5).describe('check_in and medicine_reminder: how many calls before giving up.'),
    minutesBetweenTries: z.number().int().min(1).max(120),
  }),
  do: z.object({
    ring: z
      .array(z.object({ contacts: ContactIds, seconds: z.number().int().min(15).max(60) }))
      .describe('Groups rung one after another. Contacts inside one group ring at the same time. [] for check_in and medicine_reminder, which call the parent.'),
    text: ContactIds.describe('Contacts who get an SMS straight away (emergencies), or if there is no answer (calls to the parent).'),
    textUpdateAfterCall: ContactIds.describe('check_in and medicine_reminder: who gets a short SMS update after each call.'),
    ifNoAnswer: z
      .enum(['nothing', 'text', 'start_emergency'])
      .describe("check_in and medicine_reminder: what happens if the parent doesn't answer any try."),
    say: z.string().nullable().describe('medicine_reminder: what to remind the parent about, e.g. "BP tablet".'),
  }),
});

export const CarePlanSchema = z.object({
  rules: z.array(RuleSchema),
  quietHours: z.array(
    z.object({
      contact: z.string(),
      from: Time,
      to: Time,
      emergencies: z
        .enum(['text_only', 'call_last'])
        .describe('text_only = never call in these hours, just text. call_last = call only if nobody else answered.'),
    }),
  ),
});

export type Rule = z.infer<typeof RuleSchema>;
export type CarePlan = z.infer<typeof CarePlanSchema>;
export type EmergencyKind = 'emergency' | 'medical';

const NIGHT = { from: '23:00', to: '07:00' };

/** Used until the family saves a plan: ring everyone, people who are asleep last. */
export function defaultPlan(family: Family): CarePlan {
  return {
    rules: [
      {
        when: { trigger: 'emergency', times: [], forDays: null },
        check: { days: 'any', person: null, tries: 1, minutesBetweenTries: 10 },
        do: {
          ring: [{ contacts: family.contacts.map((c) => c.id), seconds: 30 }],
          text: [],
          textUpdateAfterCall: [],
          ifNoAnswer: 'nothing',
          say: null,
        },
      },
    ],
    quietHours: family.contacts.map((c) => ({ contact: c.id, ...NIGHT, emergencies: 'call_last' as const })),
  };
}

/** Mistakes the schema can't catch. An empty list means the plan can be used. */
export function planProblems(plan: CarePlan, family: Family): string[] {
  const problems: string[] = [];
  const ids = new Set(family.contacts.map((c) => c.id));
  const mustExist = (id: string): void => {
    if (!ids.has(id)) problems.push(`Unknown contact "${id}". Use only: ${[...ids].join(', ')}.`);
  };

  const seen = new Set<string>();
  for (const rule of plan.rules) {
    const { trigger, times } = rule.when;
    [...rule.do.ring.flatMap((g) => g.contacts), ...rule.do.text, ...rule.do.textUpdateAfterCall].forEach(mustExist);
    if (rule.check.person) mustExist(rule.check.person);

    const isEmergency = trigger === 'emergency' || trigger === 'medical';
    if (isEmergency && !rule.do.ring.some((g) => g.contacts.length > 0)) problems.push(`The ${trigger} rule must ring at least one contact.`);
    if ((trigger === 'check_in' || trigger === 'medicine_reminder') && times.length === 0) {
      problems.push(`The ${trigger} rule needs at least one time.`);
    }
    if (trigger === 'medicine_reminder' && !rule.do.say) problems.push('The medicine_reminder rule needs "say": what to remind about.');
    if (isEmergency) {
      const key = `${trigger}/${rule.check.days}`;
      if (seen.has(key)) problems.push(`Two ${trigger} rules for "${rule.check.days}" days. Merge them into one.`);
      seen.add(key);
    }
  }
  plan.quietHours.forEach((q) => {
    mustExist(q.contact);
  });
  return problems;
}

export interface RingPlan {
  steps: { contacts: Contact[]; seconds: number }[];
  /** Texted at the start instead of (or as well as) being called. */
  textNow: Contact[];
}

/** Works out who to ring right now, and in what order. */
export function ringPlan(plan: CarePlan, family: Family, kind: EmergencyKind, at: Date): RingPlan {
  const rule =
    matchingRule(plan, family, kind, at) ??
    matchingRule(plan, family, 'emergency', at) ??
    matchingRule(defaultPlan(family), family, 'emergency', at);
  const steps: RingPlan['steps'] = [];
  const textNow = new Set((rule?.do.text ?? []).map((id) => findContact(family, id)).filter((c) => c !== undefined));
  const last: Contact[] = [];

  for (const group of rule?.do.ring ?? []) {
    const awake: Contact[] = [];
    for (const id of group.contacts) {
      const contact = findContact(family, id);
      if (!contact) continue;
      const quiet = quietRule(plan, contact, at);
      if (!quiet) awake.push(contact);
      else {
        textNow.add(contact);
        if (quiet === 'call_last') last.push(contact);
      }
    }
    if (awake.length > 0) steps.push({ contacts: awake, seconds: group.seconds });
  }
  if (last.length > 0) steps.push({ contacts: last, seconds: 30 });
  return { steps, textNow: [...textNow] };
}

/** How to treat a contact right now, or null if they can be called normally. */
export function quietRule(plan: CarePlan, contact: Contact, at: Date): 'text_only' | 'call_last' | null {
  return plan.quietHours.find((q) => q.contact === contact.id && isWithin(q, contact.timeZone, at))?.emergencies ?? null;
}

function matchingRule(plan: CarePlan, family: Family, trigger: EmergencyKind, at: Date): Rule | undefined {
  const today = localTime(family.parent.timeZone, at).isWeekend ? 'weekends' : 'weekdays';
  const rules = plan.rules.filter((r) => r.when.trigger === trigger);
  return rules.find((r) => r.check.days === today) ?? rules.find((r) => r.check.days === 'any');
}

/**
 * The plan as plain sentences for the family to confirm. Built from the saved
 * structure, not by the AI, so what they read is exactly what will run.
 */
export function describePlan(plan: CarePlan, family: Family): string[] {
  const names = (ids: string[]): string => nameList(ids.map((id) => findContact(family, id) ?? { name: id }));
  const lines: string[] = [];

  for (const { when, check, do: act } of plan.rules) {
    const days = check.days === 'any' ? '' : ` (${check.days} only)`;
    const limit = when.forDays ? `, for ${when.forDays} days` : '';
    const daily = check.days === 'any' ? 'every day' : `on ${check.days}`;

    switch (when.trigger) {
      case 'emergency':
      case 'medical': {
        const label = when.trigger === 'emergency' ? 'Fall or needs help' : 'Very unwell (also told to call 112)';
        const order = act.ring.map((g) => `ring ${names(g.contacts)}${g.contacts.length > 1 ? ' at the same time' : ''} for ${g.seconds}s`);
        lines.push(`${label}${days}: ${order.join(', then ')}. First to press 1 takes charge, everyone else gets an SMS`);
        if (act.text.length > 0) lines.push(`${label}${days}: text ${names(act.text)} straight away`);
        break;
      }
      case 'wants_to_talk':
        lines.push(`Asks to talk to ${check.person ? names([check.person]) : 'someone'}: call them, and text them to call back if they don't answer`);
        break;
      case 'check_in':
      case 'medicine_reminder': {
        const label = when.trigger === 'check_in' ? 'Check-in call' : `Reminder call (${act.say ?? 'medicine'})`;
        lines.push(`${label}: ${when.times.join(' and ')} ${daily}${limit}`);
        const miss =
          act.ifNoAnswer === 'start_emergency'
            ? 'start the emergency plan'
            : act.ifNoAnswer === 'text'
              ? `text ${act.text.length > 0 ? names(act.text) : 'the family'}`
              : 'just record it';
        const gap = check.tries > 1 ? `, ${check.minutesBetweenTries} minutes apart` : '';
        lines.push(`${label}: after ${check.tries} unanswered ${check.tries === 1 ? 'call' : 'calls'}${gap}, ${miss}`);
        if (act.textUpdateAfterCall.length > 0) lines.push(`${label}: text ${names(act.textUpdateAfterCall)} an update after each call`);
        break;
      }
    }
  }

  for (const q of plan.quietHours) {
    const contact = findContact(family, q.contact);
    const how = q.emergencies === 'text_only' ? 'text only, never call' : 'text first, call only if nobody else answers';
    lines.push(`${contact?.name ?? q.contact}, ${q.from} to ${q.to} their time (${contact?.city ?? '?'}): ${how}`);
  }
  return lines;
}
