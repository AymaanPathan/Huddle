// What the family's web page receives. The frontend imports these types.
import type { CareEngine, LiveIncident } from '../care/engine.js';
import type { CarePlan } from '../care/plan.js';
import type { PlanStore } from '../care/planStore.js';
import type { Contact, Family } from '../family/family.js';
import type { SpokenLine, Timeline, TimelineEvent } from '../timeline.js';

export type { CarePlan, LiveIncident, SpokenLine, TimelineEvent };
export type { Rule } from '../care/plan.js';

/**
 * How the parent is doing, worked out from what really happened:
 * - emergency / on_call: happening now
 * - needs_attention: an emergency where nobody got through to the parent
 * - handled: a family member talked to them after an emergency
 * - unwell / fine: from their last conversation, within a day
 * - heard: they talked, but Huddle couldn't tell how they are
 * - quiet: not heard from for a day. Never shown as "fine".
 * - never: no conversation yet
 */
export interface ParentStatus {
  kind: 'emergency' | 'on_call' | 'needs_attention' | 'handled' | 'unwell' | 'fine' | 'heard' | 'quiet' | 'never';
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
  parent: Omit<Family['parent'], 'phone'> & { phone: string | null };
  contacts: DashboardContact[];
  status: ParentStatus;
  lastHeard: string | null;
  live: LiveIncident | null;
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
  family: Family;
  engine: CareEngine;
  plans: PlanStore;
  timeline: Timeline;
}
