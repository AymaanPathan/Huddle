// What a space is made of. Huddle only stores what people told it: their hours, their answers
// and what they marked as done. It never guesses what someone is doing right now.

/** When someone can be asked. Days are 0 (Sunday) to 6. "22:00 to 06:00" runs into the next day. */
export interface Hours {
  days: number[];
  from: string;
  to: string;
}

export type MemberStatus = 'invited' | 'joined' | 'declined';

export interface Member {
  id: string;
  name: string;
  /** "+14155550123", or "" when they only use the web page. */
  phone: string;
  relation: string;
  skills: string[];
  /** Null means any time. */
  hours: Hours | null;
  timeZone: string;
  allowCalls: boolean;
  /** About how many minutes away they live. Huddle asks the closest first when it is urgent. */
  minutesAway?: number | null | undefined;
  status: MemberStatus;
  /** "practice" means someone played their part, so they never really agreed. */
  joinedVia: 'owner' | 'app' | 'text' | 'practice' | null;
  accountId: string | null;
  invite: { token: string; at: string } | null;
  /** Why the last text to them failed. */
  problem: string | null;
}

export interface Repeat {
  days: number[];
  time: string;
}

export interface PlanStep {
  title: string;
  details: string;
  /** What it takes, e.g. "driving". Used to find someone else. */
  skill: string;
  /** Who to ask, best first. */
  people: string[];
  /** Days after the start (0 is the same day), and a local time. */
  due: { day: number; time: string } | null;
  /** Earlier steps (by position, from 0) that must be done first. */
  after: number[];
  /** Where it stands on the workflow canvas, if someone moved it. */
  at?: { x: number; y: number } | undefined;
}

export interface Plan {
  title: string;
  steps: PlanStep[];
  repeat: Repeat | null;
  /** Parts of the request Huddle could not put in the plan. */
  notSupported: string[];
}

/**
 * draft: waiting for approval. waiting: for an earlier task, or for someone's hours.
 * asking: waiting for an answer. stuck: a person has to decide.
 */
export type TaskStatus = 'draft' | 'waiting' | 'asking' | 'accepted' | 'stuck' | 'done' | 'cancelled';

export interface Try {
  member: string;
  at: string;
  channel: 'call' | 'text' | 'app';
  answer: 'yes' | 'no' | 'silence' | 'failed' | null;
}

export interface Task {
  id: string;
  /** Short number people use when they reply by text. */
  code: number;
  /** `ask` is the request in the words of whoever asked, when there were any. */
  plan: { id: string; title: string; ask?: string };
  workflowId: string | null;
  title: string;
  details: string;
  skill: string;
  people: string[];
  after: string[];
  due: string | null;
  status: TaskStatus;
  holder: string | null;
  tries: Try[];
  /** Why it is waiting or stuck, in plain words. */
  problem: string | null;
  requestedBy: string | null;
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
  doneBy: string | null;
  reminded: boolean;
  /** When the person doing it said they would get there. */
  eta?: string | null;
  /** When they said they got there. */
  arrivedAt?: string | null;
}

export interface Workflow {
  id: string;
  name: string;
  prompt: string;
  steps: PlanStep[];
  repeat: Repeat | null;
  enabled: boolean;
  /** The local date it last started by itself. */
  lastRun: string | null;
}

export interface SpaceInfo {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
  timeZone: string;
  /** Off: nothing leaves this server, and the owner can answer for everyone. */
  live: boolean;
  /** On: plans start without approval, and Huddle looks for someone else by itself. */
  autopilot: boolean;
  /** The ready-made space with fixed people. */
  demo: boolean;
  /** Practice only: tasks made after this moment are answered by themselves. */
  autoplaySince: string | null;
}

export type EventType = 'info' | 'ask' | 'yes' | 'no' | 'here' | 'done' | 'problem' | 'join' | 'request' | 'workflow';

export interface SpaceEvent {
  id: number;
  at: string;
  type: EventType;
  text: string;
  taskId: string | null;
  memberId: string | null;
}

export interface Message {
  id: number;
  at: string;
  memberId: string;
  from: 'huddle' | 'member';
  channel: 'call' | 'text' | 'app';
  text: string;
}

// ── What the web page gets ───────────────────────────────────

export type MemberView = Omit<Member, 'phone' | 'accountId' | 'invite'> & {
  phoneEnd: string | null;
  hasLogin: boolean;
  isOwner: boolean;
  /** By their own stated hours. */
  available: boolean;
  availableFrom: string | null;
  /** Tasks they finished in the last 30 days. */
  helped: number;
  /** Only the owner sees this. */
  inviteToken: string | null;
};

export type TaskView = Task & { late: boolean };

export interface SpaceView extends Omit<SpaceInfo, 'ownerId' | 'autoplaySince'> {
  me: string;
  isOwner: boolean;
  autoplay: boolean;
  /** The number to call or text. Empty in practice. */
  number: string;
  /** People talking with Huddle right now. */
  onCall: string[];
  members: MemberView[];
  tasks: TaskView[];
  workflows: Workflow[];
  events: SpaceEvent[];
  /** The owner sees everyone's calls and texts. Everyone else sees their own. */
  messages: Message[];
}

export interface SpaceSummary {
  id: string;
  name: string;
  demo: boolean;
  live: boolean;
  isOwner: boolean;
  people: { id: string; name: string }[];
  open: number;
  needsYou: number;
}

export interface InviteView {
  space: string;
  inviter: string;
  live: boolean;
  member: Pick<Member, 'name' | 'relation' | 'skills' | 'hours' | 'timeZone' | 'allowCalls'> & { phoneEnd: string | null };
}

export interface PlanResult {
  /** Set when tasks were made. Their status says if they wait for approval. */
  planId: string | null;
  /** Set when the request repeats: nothing is saved until someone confirms it. */
  workflow: Plan | null;
  notSupported: string[];
}
