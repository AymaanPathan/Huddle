import type { Contact, Family, Skill } from '../family/family.js';
import { quietRule, ruleFor } from './plan.js';
import type { CarePlan } from './plan.js';

/** Everyday needs, next to emergencies and wanting to talk. */
export const NEEDS = ['medicine', 'ride', 'bill', 'doctor_visit', 'errand', 'lonely'] as const;
export type Need = (typeof NEEDS)[number];

/** Who can help when the family hasn't written a rule, and whether they must be close by. */
const HELPED_BY: Record<Need, { skills: Skill[]; inPerson: boolean }> = {
  medicine: { skills: ['errands'], inPerson: true },
  ride: { skills: ['rides'], inPerson: true },
  bill: { skills: ['money'], inPerson: false },
  doctor_visit: { skills: ['health', 'rides'], inPerson: true },
  errand: { skills: ['errands'], inPerson: true },
  lonely: { skills: [], inPerson: false },
};

export interface Helper {
  contact: Contact;
  asleep: boolean;
}

/**
 * Who to ask about a need, best first. The family's rule decides. Without one,
 * it's whoever helps with that kind of thing, and then anyone.
 * People who are awake come before people who are asleep.
 */
export function pickHelpers(plan: CarePlan, family: Family, need: Need, at: Date): Helper[] {
  const reachable = family.contacts.filter((c) => c.phone);
  const rule = ruleFor(plan, family, need, at);
  const inRule = (rule?.do.ring ?? [])
    .flatMap((group) => group.contacts)
    .map((id) => reachable.find((c) => c.id === id))
    .filter((c) => c !== undefined);

  let people = [...new Set(inRule)];
  if (people.length === 0) {
    const { skills, inPerson } = HELPED_BY[need];
    const skilled = reachable.filter((c) => c.skills.some((s) => skills.includes(s)));
    people = skilled.length > 0 ? skilled : reachable;
    if (inPerson) people = people.toSorted((a, b) => distance(a, family) - distance(b, family));
  }
  const helpers = people.map((contact) => ({ contact, asleep: quietRule(plan, contact, at) !== null }));
  return helpers.toSorted((a, b) => Number(a.asleep) - Number(b.asleep));
}

/** 0 = same city, 1 = same time zone, 2 = far away. */
function distance(contact: Contact, { parent }: Family): number {
  if (contact.city.toLowerCase().includes(parent.city.toLowerCase())) return 0;
  return contact.timeZone === parent.timeZone ? 1 : 2;
}
