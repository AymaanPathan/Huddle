import { NEEDS, pickHelpers } from '../care/needs.js';
import type { Need } from '../care/needs.js';
import { quietRule } from '../care/plan.js';
import type { LiveIncident } from '../care/engine.js';
import type { TimelineEvent } from '../timeline.js';
import type { DashboardSources, Overview, ParentStatus } from './types.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const EVENT_LIMIT = 300;
const LINE_LIMIT = 80;

export function buildOverview(sources: DashboardSources, now = new Date()): Overview {
  const { demo, huddleNumber, family, engine, plans, huddles, timeline, practice } = sources;
  const saved = plans.latest();
  const current = saved?.plan ?? plans.current();
  const events = timeline.latest(EVENT_LIMIT);
  const live = engine.live();
  const lastHeard = timeline.lastHeard();

  return {
    demo,
    now: now.toISOString(),
    huddleNumber,
    parent: { ...family.parent, phone: lastDigits(family.parent.phone) },
    contacts: family.contacts.map((c) => ({ ...c, phone: lastDigits(c.phone), quietNow: quietRule(current, c, now) })),
    status: parentStatus(events, live, engine.parentIsOnCall(), lastHeard, now),
    lastHeard,
    live,
    huddles: [...huddles.unfinished(), ...huddles.finishedSince(new Date(now.getTime() - DAY_MS))],
    helpersFor: Object.fromEntries(
      NEEDS.map((need) => [need, pickHelpers(current, family, need, now).map((h) => h.contact.id)]),
    ) as Record<Need, string[]>,
    practice: practice?.state() ?? null,
    events,
    conversation: timeline.latestLines(LINE_LIMIT),
    plan: {
      id: saved?.id ?? 0,
      current,
      author: saved?.author ?? null,
      savedAt: saved?.savedAt ?? null,
      timedRulesRun: false,
    },
  };
}

/** Events are newest first. */
export function parentStatus(
  events: TimelineEvent[],
  live: LiveIncident | null,
  onCall: boolean,
  lastHeard: string | null,
  now: Date,
): ParentStatus {
  const isRecent = (at: string): boolean => now.getTime() - Date.parse(at) < DAY_MS;

  if (live?.kind === 'emergency') {
    return { kind: 'emergency', at: live.startedAt, summary: live.summary, contactId: live.claimedBy };
  }

  const situation = events.find((e) => e.type === 'situation');
  const emergency = events.find((e) => e.type === 'emergency');
  // Only an ordinary chat since then means all is well. Asking for someone doesn't.
  const wasFineLater = emergency && situation && situation.id > emergency.id && situation.data.category === 'casual_chat';

  if (emergency && isRecent(emergency.at) && !wasFineLater) {
    const story = events.filter((e) => e.incidentId === emergency.incidentId);
    const helped = story.find((e) => e.type === 'connected' || e.type === 'claimed');
    const failed = story.some((e) => e.type === 'unanswered' || e.type === 'unreachable');
    const talked = story.some((e) => e.type === 'closed');
    const resolved = story.find((e) => e.type === 'resolved');
    if (resolved) return { kind: 'resolved', at: resolved.at, summary: emergency.text, contactId: resolved.data.contacts?.[0] ?? null };
    return {
      kind: talked && !failed ? 'handled' : 'needs_attention',
      at: story[0]?.at ?? emergency.at,
      summary: emergency.text,
      contactId: helped?.data.contacts?.[0] ?? null,
    };
  }

  if (onCall) return { kind: 'on_call', at: lastHeard, summary: null, contactId: null };
  if (!lastHeard) return { kind: 'never', at: null, summary: null, contactId: null };
  if (!isRecent(lastHeard)) return { kind: 'quiet', at: lastHeard, summary: null, contactId: null };

  const summary = situation && isRecent(situation.at) ? (situation.data.summary ?? null) : null;
  if (summary === null) return { kind: 'heard', at: lastHeard, summary, contactId: null };
  const category = situation?.data.category;
  const isNeed = (NEEDS as readonly (string | undefined)[]).includes(category);
  const kind = isNeed ? 'asked' : category === 'unwell_non_urgent' ? 'unwell' : 'fine';
  return { kind, at: lastHeard, summary, contactId: null };
}

function lastDigits(phone: string): string | null {
  return phone ? phone.slice(-4) : null;
}
