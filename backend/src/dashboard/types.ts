// What the family's web page receives. The frontend imports these types.
import type { CareEngine, LiveIncident } from '../care/engine.js';
import type { Huddle, HuddleStore } from '../care/huddles.js';
import type { Need } from '../care/needs.js';
import type { CarePlan } from '../care/plan.js';
import type { PlanStore } from '../care/planStore.js';
import type { Contact, Family } from '../family/family.js';
import type { Practice, PracticeState } from '../practice.js';
import type { SpokenLine, Timeline, TimelineEvent } from '../timeline.js';

export type { CarePlan, Huddle, LiveIncident, Need, PracticeState, SpokenLine, TimelineEvent };
export type { Rule } from '../care/plan.js';
export type { Skill } from '../family/family.js';
export type { ContactInput, ParentInput } from '../family/familyStore.js';

/**
 * How the parent is doing, worked out from what really happened:
 * - emergency / on_call: happening now
 * - needs_attention: an emergency where nobody got through to the parent
 * - handled: a family member talked to them after an emergency
 * - resolved: the family marked an emergency as over
 * - asked: they asked for something everyday
 * - unwell / fine: from their last conversation, within a day
 * - heard: they talked, but Huddle couldn't tell how they are
 * - quiet: not heard from for a day. Never shown as "fine".
 * - never: no conversation yet
 */
export interface ParentStatus {
  kind: 'emergency' | 'on_call' | 'needs_attention' | 'handled' | 'resolved' | 'asked' | 'unwell' | 'fine' | 'heard' | 'quiet' | 'never';
  at: string | null;
  summary: string | null;
  contactId: string | null;
}

export interface DashboardContact extends Omit<Contact, 'phone'> {
  /** Last digits only, or null if there is no number. */
  phone: string | null;
  /** The quiet-hours rule that applies at this moment. */
  quietNow: 'text_only' | 'call_last' | null;
}

export interface Overview {
  demo: boolean;
  now: string;
  /** The number everyone calls. */
  huddleNumber: string;
  parent: Omit<Family['parent'], 'phone'> & { phone: string | null };
  contacts: DashboardContact[];
  status: ParentStatus;
  lastHeard: string | null;
  live: LiveIncident | null;
  /** Not finished yet, newest first, and then what was finished in the last day. */
  huddles: Huddle[];
  /** Who Huddle would ask about each need right now, best first. */
  helpersFor: Record<Need, string[]>;
  /** Demo mode only. */
  practice: PracticeState | null;
  /** Newest first. */
  events: TimelineEvent[];
  /** Oldest first. */
  conversation: SpokenLine[];
  plan: {
    /** 0 until the family saves a plan. */
    id: number;
    current: CarePlan;
    author: string | null;
    savedAt: string | null;
    /** False until Day 10: timed rules are saved but not run yet. */
    timedRulesRun: boolean;
  };
}

export interface DraftResponse {
  plan: CarePlan;
  notSupported: string[];
}

export interface DashboardSources {
  demo: boolean;
  huddleNumber: string;
  family: Family;
  engine: CareEngine;
  plans: PlanStore;
  huddles: HuddleStore;
  timeline: Timeline;
  practice?: Practice | undefined;
}
