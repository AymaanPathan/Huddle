// What the web page receives. The frontend imports these types.
import type { LiveIncident } from '../care/engine.js';
import type { Huddle } from '../care/huddles.js';
import type { CarePlan } from '../care/plan.js';
import type { Contact, Family } from '../family/family.js';
import type { SpokenLine, TimelineEvent } from '../timeline.js';

export type { CarePlan, Huddle, LiveIncident, SpokenLine, TimelineEvent };
export type { Rule, Trigger } from '../care/plan.js';
export type { Skill } from '../family/family.js';
export type { ContactInput, ParentInput } from '../family/familyStore.js';

/** Phone numbers never leave the server whole: the page sees the last digits. */
export type ParentView = Omit<Family['parent'], 'phone'> & { phone: string | null };

export interface PersonView extends Omit<Contact, 'phone'> {
  phone: string | null;
  /** Their quiet-hours rule at this moment. */
  quietNow: 'text_only' | 'call_last' | null;
}

/** Which of the four parts of a circle are done. */
export interface SetupState {
  info: boolean;
  people: boolean;
  workflows: boolean;
}

export interface CircleSummary {
  id: string;
  name: string;
  createdAt: string;
  parent: { name: string; address: string; city: string } | null;
  people: number;
  workflowsOn: number;
  setup: SetupState;
  live: LiveIncident | null;
  lastRun: { summary: string; at: string; status: Huddle['status'] } | null;
}

export interface CircleDetail {
  id: string;
  name: string;
  createdAt: string;
  /** The one number the parent calls, and that calls everyone. */
  huddleNumber: string;
  parent: ParentView;
  people: PersonView[];
  setup: SetupState;
  live: LiveIncident | null;
}

export interface WorkflowView {
  id: string;
  name: string;
  prompt: string;
  author: string | null;
  enabled: boolean;
  plan: CarePlan;
  /** The rules as plain sentences, built from the rules themselves. */
  lines: string[];
  createdAt: string;
  updatedAt: string;
  runs: number;
  lastRunAt: string | null;
}

export interface DraftResponse {
  title: string;
  plan: CarePlan;
  lines: string[];
  /** Parts of the prompt Huddle can't do. */
  notSupported: string[];
  /** Why it can't be saved next to the other workflows. Empty when it can. */
  problems: string[];
}

/** One run of a workflow, from start to finish. */
export interface RunView extends Huddle {
  /** Oldest first. */
  events: TimelineEvent[];
  /** The parent's call with the AI, if this run came from one. */
  conversation: SpokenLine[];
}

export interface ActivityView {
  live: LiveIncident | null;
  /** Newest first. */
  runs: RunView[];
  /** Changes to the circle, and calls that didn't start a run. Newest first. */
  log: TimelineEvent[];
}
