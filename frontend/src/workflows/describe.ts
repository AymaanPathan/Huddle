import type { CarePlan, Need, Overview, Rule } from '../lib/types';
import { names } from '../lib/people';
import { readableTime } from '../lib/time';

export type WorkflowKind = Rule['when']['trigger'] | 'missed_call';

/** One entry in the workflow list. Built-in ones have no rule: Huddle always does them. */
export interface Workflow {
  key: string;
  kind: WorkflowKind;
  title: string;
  when: string;
  rule: Rule | null;
  /** Part of Huddle itself, so it can't be removed. */
  builtIn: boolean;
}

const TITLES: Record<WorkflowKind, string> = {
  emergency: 'Falls or needs help',
  medical: 'Feels very unwell',
  wants_to_talk: 'Wants to talk',
  check_in: 'Daily check-in',
  medicine_reminder: 'Medicine reminder',
  missed_call: 'Gives a missed call',
  medicine: 'Medicine has run out',
  ride: 'Needs a ride',
  bill: 'Bills and money',
  doctor_visit: 'Doctor visit',
  errand: 'Errands',
  lonely: 'Feels lonely',
};

const NEEDS: readonly Need[] = ['medicine', 'ride', 'bill', 'doctor_visit', 'errand', 'lonely'];
export const isNeed = (kind: WorkflowKind): kind is Need => (NEEDS as readonly string[]).includes(kind);

/** Most urgent first. */
const ORDER: WorkflowKind[] = ['emergency', 'medical', 'wants_to_talk', 'medicine', 'ride', 'bill', 'doctor_visit', 'errand', 'lonely', 'check_in', 'medicine_reminder', 'missed_call'];

export const isTimed = (kind: WorkflowKind): boolean => kind === 'check_in' || kind === 'medicine_reminder';

export function workflowsOf(plan: CarePlan, overview: Overview): Workflow[] {
  const hasMedical = plan.rules.some((r) => r.when.trigger === 'medical');
  const seen = new Map<string, number>();
  const list = plan.rules.map((rule): Workflow => {
    const { trigger, times, forDays } = rule.when;
    const days = rule.check.days === 'any' ? '' : (rule.check.days === 'weekdays' ? 'Weekdays' : 'Weekends');
    const timed = isTimed(trigger);
    const base = `${trigger}/${rule.check.days}/${rule.do.say ?? ''}/${rule.check.person ?? ''}`;
    const copies = seen.get(base) ?? 0;
    seen.set(base, copies + 1);

    let title = TITLES[trigger];
    if (trigger === 'emergency' && !hasMedical) title = 'Falls or feels very unwell';
    if (trigger === 'medicine_reminder' && rule.do.say) title = `${rule.do.say} reminder`;
    if (trigger === 'wants_to_talk' && rule.check.person) title = `Wants to talk to ${names(overview, [rule.check.person])}`;
    const when = timed
      ? `${times.map(readableTime).join(' and ')}${days ? `, ${days.toLowerCase()}` : ', every day'}${forDays ? ` for ${forDays} days` : ''}`
      : days || 'Any time';
    return { key: `${base}/${copies}`, kind: trigger, title, when, rule, builtIn: false };
  });

  const builtIn = (kind: WorkflowKind): Workflow => ({ key: kind, kind, title: TITLES[kind], when: 'Always on', rule: null, builtIn: true });
  if (!plan.rules.some((r) => r.when.trigger === 'emergency')) {
    list.push({ ...builtIn('emergency'), rule: ringEveryone(overview) });
  }
  if (!plan.rules.some((r) => r.when.trigger === 'wants_to_talk')) list.push(builtIn('wants_to_talk'));
  for (const need of NEEDS) {
    if (!plan.rules.some((r) => r.when.trigger === need)) list.push(builtIn(need));
  }
  list.push(builtIn('missed_call'));
  return list.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** What the engine does in an emergency when the family hasn't written a rule for it. */
function ringEveryone(overview: Overview): Rule {
  return {
    when: { trigger: 'emergency', times: [], forDays: null },
    check: { days: 'any', person: null, tries: 1, minutesBetweenTries: 10 },
    do: {
      ring: [{ contacts: overview.contacts.map((c) => c.id), seconds: 30 }],
      text: [],
      textUpdateAfterCall: [],
      ifNoAnswer: 'nothing',
      say: null,
    },
  };
}
