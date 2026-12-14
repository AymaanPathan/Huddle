import type { CarePlan, Need, Overview } from '../lib/types';
import { names } from '../lib/people';
import { readableTime } from '../lib/time';
import type { Workflow } from './describe';

// Draws a workflow as boxes, following what the care engine really does
// (backend/src/care). Top to bottom: when, check, do.

export type StepKind = 'when' | 'check' | 'ring' | 'text' | 'say' | 'join' | 'alert' | 'done';

export interface Step {
  id: string;
  kind: StepKind;
  title: string;
  detail?: string;
  /** Contacts shown inside the box, with a note such as their night hours. */
  people?: { id: string; note?: string }[];
  /** Order from top to bottom. Halves sit in between. */
  order: number;
  /** Sideways position: 0 is the main path. */
  lane: number;
}

export interface Link {
  from: string;
  to: string;
  label?: string;
}

export interface Graph {
  steps: Step[];
  links: Link[];
}

export function drawWorkflow(workflow: Workflow, plan: CarePlan, overview: Overview): Graph {
  switch (workflow.kind) {
    case 'emergency':
    case 'medical':
      return drawEmergency(workflow, plan, overview);
    case 'wants_to_talk':
      return drawWantsToTalk(workflow, plan, overview);
    case 'check_in':
    case 'medicine_reminder':
      return drawTimedCall(workflow, overview);
    case 'missed_call':
      return drawMissedCall(overview);
    default:
      return drawNeed(workflow, workflow.kind, plan, overview);
  }
}

function drawEmergency(workflow: Workflow, plan: CarePlan, overview: Overview): Graph {
  const who = overview.parent.address;
  const rule = workflow.rule;
  const steps: Step[] = [];
  const links: Link[] = [];
  let order = 0;
  let previous = '';
  const add = (step: Omit<Step, 'order' | 'lane'>, label?: string): void => {
    steps.push({ ...step, order, lane: 0 });
    if (previous) links.push({ from: previous, to: step.id, ...(label && { label }) });
    previous = step.id;
    order++;
  };

  const medical = workflow.kind === 'medical';
  add({
    id: 'when',
    kind: 'when',
    title: medical ? `${who} feels very unwell` : `${who} falls or needs help`,
    detail: medical ? 'Chest pain, trouble breathing, very sick' : 'Huddle understands it from the phone call',
  });
  if (medical) add({ id: 'say112', kind: 'say', title: 'Say: call 112 now', detail: 'While the family is being called' });

  const inRule = new Set((rule?.do.ring ?? []).flatMap((group) => group.contacts));
  const quiet = plan.quietHours.filter((q) => inRule.has(q.contact));
  if (quiet.length > 0) {
    add({
      id: 'night',
      kind: 'check',
      title: 'Is it night for them?',
      people: quiet.map((q) => ({ id: q.contact, note: `${readableTime(q.from)} – ${readableTime(q.to)}` })),
    });
  }
  const textNow = [...new Set([...(rule?.do.text ?? []), ...quiet.map((q) => q.contact)])];
  if (textNow.length > 0) {
    const asleepOnly = textNow.filter((id) => !(rule?.do.text ?? []).includes(id));
    steps.push({
      id: 'textNow',
      kind: 'text',
      title: 'Text straight away',
      people: textNow.map((id) => ({ id, ...(asleepOnly.includes(id) && { note: 'if asleep' }) })),
      order: order - 1,
      lane: -1,
    });
    links.push({ from: previous, to: 'textNow', ...(quiet.length > 0 && { label: 'yes' }) });
  }

  const rings: string[] = [];
  (rule?.do.ring ?? []).forEach((group, index) => {
    const id = `ring${index}`;
    rings.push(id);
    const together = group.contacts.length > 1 ? 'Ring together' : 'Ring';
    add(
      { id, kind: 'ring', title: `${together}, ${group.seconds} sec`, people: group.contacts.map((c) => ({ id: c })) },
      index > 0 ? 'no answer' : quiet.length > 0 ? 'awake' : undefined,
    );
  });
  const wake = quiet.filter((q) => q.emergencies === 'call_last').map((q) => q.contact);
  if (wake.length > 0) {
    rings.push('ringLast');
    add({ id: 'ringLast', kind: 'ring', title: 'Wake whoever is asleep', people: wake.map((id) => ({ id })) }, 'no answer');
  }
  add(
    { id: 'nobody', kind: 'alert', title: 'Text everyone: urgent', detail: `Tell ${who} to call 112 or a neighbour` },
    'nobody answers',
  );

  const firstRing = steps.find((s) => s.id === rings[0])?.order ?? 1;
  steps.push({
    id: 'join',
    kind: 'join',
    title: 'First to press 1 takes charge',
    detail: `Hears what happened, then talks to ${who}. Everyone else gets a text.`,
    order: firstRing + (rings.length - 1) / 2 + (rings.length === 1 ? 0.5 : 0),
    lane: 1,
  });
  for (const from of rings) links.push({ from, to: 'join', label: 'presses 1' });
  return { steps, links };
}

function drawWantsToTalk(workflow: Workflow, plan: CarePlan, overview: Overview): Graph {
  const who = overview.parent.address;
  const person = workflow.rule?.check.person ?? null;
  const target = person ? names(overview, [person]) : 'that person';
  const hasNight = plan.quietHours.some((q) => !person || q.contact === person);
  const steps: Step[] = [
    { id: 'when', kind: 'when', title: `${who} asks for ${person ? target : 'someone'}`, detail: 'For example, “Rahul se baat karni hai”', order: 0, lane: 0 },
    {
      id: 'ring',
      kind: 'ring',
      title: `Ring ${target}, 30 sec`,
      ...(person ? { people: [{ id: person }] } : { detail: 'Anyone in the family' }),
      order: hasNight ? 2 : 1,
      lane: 0,
    },
    { id: 'join', kind: 'join', title: 'Connect them', detail: 'After they press 1', order: hasNight ? 3 : 2, lane: 0 },
    { id: 'text', kind: 'text', title: `Text ${target} to call back`, detail: `And tell ${who}`, order: hasNight ? 2 : 1.5, lane: 1 },
  ];
  const links: Link[] = [
    { from: 'ring', to: 'join', label: 'answers' },
    { from: 'ring', to: 'text', label: 'no answer' },
  ];
  if (hasNight) {
    steps.push({ id: 'night', kind: 'check', title: 'Is it night for them?', detail: 'Uses the same night hours', order: 1, lane: 0 });
    links.push({ from: 'when', to: 'night' }, { from: 'night', to: 'ring', label: 'awake' }, { from: 'night', to: 'text', label: 'yes' });
  } else {
    links.push({ from: 'when', to: 'ring' });
  }
  return { steps, links };
}

function drawTimedCall(workflow: Workflow, overview: Overview): Graph {
  const { rule } = workflow;
  if (!rule) return { steps: [], links: [] };
  const who = overview.parent.address;
  const { tries, minutesBetweenTries } = rule.check;
  const after = rule.do.textUpdateAfterCall;
  const people = (ids: string[]) => (ids.length > 0 ? { people: ids.map((id) => ({ id })) } : { detail: 'The family' });

  const missed: Omit<Step, 'order' | 'lane'> =
    rule.do.ifNoAnswer === 'start_emergency'
      ? { id: 'missed', kind: 'alert', title: 'Start the emergency workflow', detail: 'The family is rung' }
      : rule.do.ifNoAnswer === 'text'
        ? { id: 'missed', kind: 'text', title: 'Text', ...people(rule.do.text) }
        : { id: 'missed', kind: 'done', title: 'Note it on the timeline', detail: 'Nobody is called or texted' };

  return {
    steps: [
      { id: 'when', kind: 'when', title: rule.when.times.map(readableTime).join(' and '), detail: workflow.when.split(', ').slice(1).join(', ') || 'Every day', order: 0, lane: 0.5 },
      {
        id: 'call',
        kind: 'ring',
        title: `Call ${who}`,
        detail: `${workflow.kind === 'check_in' ? 'Ask how things are.' : `Remind about: ${rule.do.say ?? 'medicine'}.`} ${tries === 1 ? 'One try' : `Up to ${tries} tries, ${minutesBetweenTries} min apart`}`,
        order: 1,
        lane: 0.5,
      },
      after.length > 0
        ? { id: 'update', kind: 'text', title: 'Text a short update', ...people(after), order: 2, lane: 0 }
        : { id: 'update', kind: 'done', title: 'Note it on the timeline', order: 2, lane: 0 },
      { ...missed, order: 2, lane: 1 },
    ],
    links: [
      { from: 'when', to: 'call' },
      { from: 'call', to: 'update', label: 'answers' },
      { from: 'call', to: 'missed', label: 'no answer' },
    ],
  };
}

const NEED_STEPS: Record<Need, { title: string; detail: string; chosen: string }> = {
  medicine: { title: 'needs medicine', detail: '“BP ki dawai” is found in the medicine list', chosen: 'Helps with errands, nearest first' },
  ride: { title: 'needs a ride', detail: 'Where to, and when', chosen: 'Helps with rides, nearest first' },
  bill: { title: 'has a bill to pay', detail: 'Or anything else about money', chosen: 'Helps with money' },
  doctor_visit: { title: 'has to see a doctor', detail: 'Which doctor, and when', chosen: 'Helps with health or rides, nearest first' },
  errand: { title: 'needs something done', detail: 'Shopping, a pickup, a repair', chosen: 'Helps with errands, nearest first' },
  lonely: { title: 'would like company', detail: 'Huddle talks with them too', chosen: 'Anyone in the circle' },
};

function drawNeed(workflow: Workflow, need: Need, plan: CarePlan, overview: Overview): Graph {
  const { title, detail, chosen } = NEED_STEPS[need];
  const ids = workflow.rule?.do.ring.flatMap((g) => g.contacts) ?? overview.helpersFor[need];
  const nights = new Map(plan.quietHours.map((q) => [q.contact, `${readableTime(q.from)} – ${readableTime(q.to)}`]));
  const atNight = ids.filter((id) => nights.has(id));
  const steps: Step[] = [
    { id: 'when', kind: 'when', title: `${overview.parent.address} ${title}`, detail, order: 0, lane: 0 },
    {
      id: 'who',
      kind: 'check',
      title: 'Who to ask, in this order',
      ...(workflow.rule ? {} : { detail: chosen }),
      people: ids.map((id, i) => ({ id, note: i === 0 ? 'first' : 'if not' })),
      order: 1,
      lane: 0,
    },
    { id: 'text', kind: 'text', title: 'Text the first one', detail: 'With what is needed, and when', order: 2, lane: 0 },
    { id: 'board', kind: 'done', title: 'Keep it on the page', detail: 'Until someone marks it done', order: 3, lane: 0 },
  ];
  const links: Link[] = [
    { from: 'when', to: 'who' },
    { from: 'who', to: 'text' },
    { from: 'text', to: 'board' },
  ];
  if (atNight.length > 0) {
    steps.push({
      id: 'night',
      kind: 'check',
      title: 'Asked last at night',
      people: atNight.map((id) => ({ id, note: nights.get(id) ?? '' })),
      order: 1,
      lane: 1,
    });
    links.push({ from: 'who', to: 'night' });
  }
  return { steps, links };
}

function drawMissedCall(overview: Overview): Graph {
  const who = overview.parent.address;
  return {
    steps: [
      { id: 'when', kind: 'when', title: `${who} calls Huddle`, detail: 'The call is cut, so it costs nothing', order: 0, lane: 0.5 },
      { id: 'call', kind: 'ring', title: `Call ${who} back`, detail: 'Within a few seconds, up to 2 tries', order: 1, lane: 0.5 },
      { id: 'talk', kind: 'say', title: 'Talk, and understand', detail: 'In Hindi or English. The right workflow starts from here.', order: 2, lane: 0 },
      { id: 'missed', kind: 'alert', title: 'Start the emergency workflow', detail: 'A missed call with no answer may mean trouble', order: 2, lane: 1 },
    ],
    links: [
      { from: 'when', to: 'call' },
      { from: 'call', to: 'talk', label: 'answers' },
      { from: 'call', to: 'missed', label: 'no answer' },
    ],
  };
}
