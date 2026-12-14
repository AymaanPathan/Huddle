import { randomUUID } from 'node:crypto';
import type { Situation } from '../ai/tools.js';
import { findContact, nameList } from '../family/family.js';
import type { Contact, Family } from '../family/family.js';
import type { Timeline } from '../timeline.js';
import { quietRule, ringPlan } from './plan.js';
import type { CarePlan, EmergencyKind, RingPlan } from './plan.js';

/** What the engine needs from the phone system. Twilio in production, a fake in tests. */
export interface Phone {
  /** Calls a contact about an incident. Resolves with the call's id. */
  ringContact(incidentId: string, contact: Contact, seconds: number): Promise<string>;
  /** Calls the parent and puts them straight into the incident's conference. */
  callParentIntoConference(incidentId: string): Promise<void>;
  /** Interrupts a live call with a spoken message, then hangs up. */
  sayAndHangUp(callId: string, text: string): Promise<void>;
  hangUp(callId: string): Promise<void>;
  sms(contact: Contact, text: string): Promise<void>;
}

/** The parent's live call with the AI. */
export interface ParentLine {
  /** Has the AI say something as soon as it isn't talking. */
  say(text: { hi: string; en: string }): void;
  /** Ends the AI conversation and moves the parent into the incident's conference. */
  moveToConference(incidentId: string): void;
}

export type IncidentStatus = 'ringing' | 'claimed' | 'connected' | 'unanswered' | 'closed';

/** What is happening right now, for the dashboard. */
export interface LiveIncident {
  id: string;
  kind: 'emergency' | 'talk';
  summary: string;
  startedAt: string;
  status: IncidentStatus;
  claimedBy: string | null;
  /** Contact ids per ringing step, in the order they are tried. */
  steps: string[][];
  currentStep: number;
  ringing: string[];
}

export interface Incident {
  id: string;
  kind: 'emergency' | 'talk';
  summary: string;
  startedAt: Date;
  status: IncidentStatus;
  claimedBy: Contact | null;
  /** The parent's call this started from, or null if they never picked up. */
  parentCallSid: string | null;
}

interface ActiveIncident extends Incident {
  plan: RingPlan;
  /** Live call per contact. */
  calls: Map<string, string>;
  /** Calls we ended ourselves. Their late "call ended" signals are ignored. */
  hungUp: Set<string>;
  /** Contacts in the current group whose call hasn't ended yet. */
  waitingFor: Set<string>;
  finishStep: () => void;
  currentStep: number;
  restarts: number;
}

/** After ringing, someone who picked up gets this long to press 1. */
const DECIDE_MS = 45_000;
const MAX_RESTARTS = 2;

/**
 * Runs the care plan when something happens: rings the family in order, lets
 * the first person to press 1 take charge, joins them to the parent, and
 * texts everyone else.
 */
export class CareEngine {
  private readonly incidents = new Map<string, ActiveIncident>();
  private readonly parentLines = new Map<string, ParentLine>();

  constructor(
    private readonly family: Family,
    private readonly currentPlan: () => CarePlan,
    private readonly phone: Phone,
    private readonly timeline: Timeline,
    private readonly now: () => Date = () => new Date(),
  ) {}

  // ── The parent's call ──────────────────────────────────────

  parentConnected(callSid: string, line: ParentLine): void {
    this.parentLines.set(callSid, line);
  }

  parentDisconnected(callSid: string): void {
    this.parentLines.delete(callSid);
  }

  parentIsOnCall(): boolean {
    return this.parentLines.size > 0 || [...this.incidents.values()].some((i) => i.status === 'connected');
  }

  isRinging(callSid: string): boolean {
    return this.openIncident(callSid)?.status === 'ringing';
  }

  live(): LiveIncident | null {
    const open = [...this.incidents.values()].filter(isOpen);
    const i = open.find((incident) => incident.kind === 'emergency') ?? open[0];
    if (!i) return null;
    return {
      id: i.id,
      kind: i.kind,
      summary: i.summary,
      startedAt: i.startedAt.toISOString(),
      status: i.status,
      claimedBy: i.claimedBy?.id ?? null,
      steps: i.plan.steps.map((step) => step.contacts.map((c) => c.id)),
      currentStep: i.currentStep,
      ringing: i.status === 'ringing' ? [...i.waitingFor] : [],
    };
  }

  /** Acts on what the AI understood. Returns what the AI should know about it. */
  report(callSid: string, situation: Situation): string {
    const { category, summary, person_requested: person } = situation;
    this.timeline.record('situation', `${category} (${situation.urgency}): ${summary} State: ${situation.parent_state}`, null, {
      category,
      summary,
      state: situation.parent_state,
    });

    switch (category) {
      case 'emergency_fall':
        return this.reportEmergency(callSid, 'emergency', summary);
      case 'emergency_medical':
        return this.reportEmergency(callSid, 'medical', summary);
      case 'wants_to_talk':
        return this.reportWantsToTalk(callSid, person);
      case 'unwell_non_urgent':
        return 'Recorded for the family to see. Nobody is being called. Keep talking with him kindly.';
      case 'casual_chat':
        return 'Recorded.';
    }
  }

  /** The parent asked for help by missed call, then didn't answer when Huddle called back. */
  parentUnreachable(summary: string): void {
    if ([...this.incidents.values()].some((i) => i.kind === 'emergency' && isOpen(i))) return;
    this.start('emergency', null, summary, ringPlan(this.currentPlan(), this.family, 'emergency', this.now()));
  }

  // ── The family's calls ─────────────────────────────────────

  incident(id: string): Incident | undefined {
    return this.incidents.get(id);
  }

  /** First to press 1 wins. Returns false if someone else already has. */
  claim(incidentId: string, contactId: string): boolean {
    const incident = this.incidents.get(incidentId);
    const contact = findContact(this.family, contactId);
    if (!incident || !contact) return false;
    if (incident.status !== 'ringing') return incident.status === 'claimed' && incident.claimedBy?.id === contact.id;

    incident.status = 'claimed';
    incident.claimedBy = contact;
    this.timeline.record('claimed', `${contact.name} pressed 1 and took charge`, incident.id, { contacts: [contact.id] });
    this.hangUpExcept(incident, contact.id);
    incident.finishStep();
    return true;
  }

  /** The person in charge has heard the briefing: join them to the parent. */
  join(incidentId: string): void {
    const incident = this.incidents.get(incidentId);
    const contact = incident?.claimedBy;
    if (!incident || !contact || incident.status !== 'claimed') return;
    incident.status = 'connected';

    const line = this.lineFor(incident);
    if (line) {
      line.moveToConference(incident.id);
      this.timeline.record('connected', `${contact.name} is connected to ${this.parentName}`, incident.id, { contacts: [contact.id] });
    } else {
      this.timeline.record('call', `${this.parentName} is not on the line. Calling him to join ${contact.name}`, incident.id);
      this.phone.callParentIntoConference(incident.id).catch((err: unknown) => {
        this.problem(`Couldn't call ${this.parentName}`, err, incident);
        this.parentDidNotJoin(incident.id);
      });
    }

    if (incident.kind === 'emergency') {
      const others = this.family.contacts.filter((c) => c.id !== contact.id);
      this.text(incident, others, `Huddle: ${contact.name} is handling ${this.parentName}'s emergency. ${incident.summary}`);
    }
  }

  /** The parent didn't pick up when called into the conference. */
  parentDidNotJoin(incidentId: string): void {
    const incident = this.incidents.get(incidentId);
    const contact = incident?.claimedBy;
    if (!incident || !contact || incident.status !== 'connected') return;
    incident.status = 'closed';
    this.timeline.record('unreachable', `${this.parentName} did not answer. Told ${contact.name} to check on him`, incident.id, { contacts: [contact.id] });

    const callId = incident.calls.get(contact.id);
    if (!callId) return;
    const warning = `${this.parentName} is not answering his phone. Please go to him, or send someone, right away. If you can't reach him, call 1 1 2.`;
    this.phone.sayAndHangUp(callId, warning).catch((err: unknown) => {
      this.problem(`Couldn't warn ${contact.name}`, err, incident);
    });
  }

  /** A contact's call ended: not answered, declined, or hung up. */
  contactCallEnded(incidentId: string, contactId: string, callId: string, callStatus: string): void {
    const incident = this.incidents.get(incidentId);
    const contact = findContact(this.family, contactId);
    if (!incident || !contact || incident.hungUp.has(callId)) return;
    incident.calls.delete(contact.id);

    if (incident.claimedBy?.id === contact.id) {
      if (incident.status === 'connected') this.close(incident.id);
      if (incident.status === 'claimed') this.resumeRinging(incident, contact);
      return;
    }
    if (incident.status !== 'ringing' || !incident.waitingFor.has(contact.id)) return;

    const reason = callStatus === 'completed' ? 'did not take charge' : callStatus.replace('-', ' ');
    this.timeline.record('ringing', `${contact.name}: ${reason}`, incident.id, { contacts: [contact.id] });
    this.contactDone(incident, contact.id);
  }

  /** The family member and parent finished talking. */
  close(incidentId: string): void {
    const incident = this.incidents.get(incidentId);
    if (incident?.status !== 'connected') return;
    incident.status = 'closed';
    this.timeline.record('closed', `Call with ${incident.claimedBy?.name ?? 'the family'} ended`, incident.id);
  }

  // ── Internals ──────────────────────────────────────────────

  private reportEmergency(callSid: string, kind: EmergencyKind, summary: string): string {
    const advice = kind === 'medical' ? 'Tell him clearly to call 112 for an ambulance. ' : '';
    const open = this.openIncident(callSid);
    if (open?.kind === 'emergency') {
      open.summary = summary;
      return `${advice}The family alert is already running and now has this information. Stay with him.`;
    }
    if (open) {
      // He had asked to talk to someone. The emergency comes first.
      open.status = 'closed';
      this.hangUpExcept(open, null);
      open.finishStep();
    }

    const plan = ringPlan(this.currentPlan(), this.family, kind, this.now());
    const incident = this.start('emergency', callSid, summary, plan);
    const first = incident.plan.steps[0];
    if (!first) {
      return `${advice}Nobody in the family can be called right now. Tell him to call 112 or a neighbour, and stay with him.`;
    }
    return `${advice}Now ringing ${nameList(first.contacts)}. You may tell him that. Nobody has answered yet, so don't say anyone is coming. The system will tell him when someone answers.`;
  }

  private reportWantsToTalk(callSid: string, person: string | null): string {
    if (this.openIncident(callSid)) return 'A family call is already in progress. Tell him it is being arranged.';
    if (!person) return 'Ask him who he would like to talk to, then report again with the name.';
    const contact = findContact(this.family, person);
    if (!contact) return `"${person}" is not in his contacts. He can be connected to: ${nameList(this.family.contacts)}.`;
    if (!contact.phone) return `${contact.name} has no phone number saved, so they can't be called. Tell him that kindly.`;

    if (quietRule(this.currentPlan(), contact, this.now())) {
      this.text(null, [contact], this.callBackText());
      return `It is night where ${contact.name} lives, so they are being texted to call him back. Tell him that.`;
    }
    this.start('talk', callSid, `${this.parentName} wants to talk to you.`, {
      steps: [{ contacts: [contact], seconds: 30 }],
      textNow: [],
    });
    return `Calling ${contact.name} now. Tell him you are trying, and keep him company. The system will connect them if ${contact.name} answers.`;
  }

  private start(kind: Incident['kind'], parentCallSid: string | null, summary: string, plan: RingPlan): ActiveIncident {
    const steps = plan.steps
      .map((step) => ({ ...step, contacts: step.contacts.filter((c) => c.phone) }))
      .filter((step) => step.contacts.length > 0);
    const incident: ActiveIncident = {
      id: randomUUID(),
      kind,
      summary,
      startedAt: this.now(),
      status: 'ringing',
      claimedBy: null,
      parentCallSid,
      plan: { steps, textNow: plan.textNow },
      calls: new Map(),
      hungUp: new Set(),
      waitingFor: new Set(),
      finishStep: () => undefined,
      currentStep: 0,
      restarts: 0,
    };
    this.incidents.set(incident.id, incident);

    if (kind === 'emergency') {
      this.timeline.record('emergency', summary, incident.id);
      this.text(incident, plan.textNow, `Huddle: ${summary} The family is being called now.`);
    }
    void this.ringFamily(incident);
    return incident;
  }

  private async ringFamily(incident: ActiveIncident): Promise<void> {
    // A restart begins its own round, so this one must stop.
    const round = incident.restarts;
    const isOver = (): boolean => incident.status !== 'ringing' || incident.restarts !== round;
    for (const [index, step] of incident.plan.steps.entries()) {
      if (isOver()) return;
      incident.currentStep = index;
      await this.ringTogether(incident, step.contacts, step.seconds);
    }
    if (!isOver()) this.nobodyAnswered(incident);
  }

  /** Resolves when someone takes charge, everyone's call has ended, or time runs out. */
  private ringTogether(incident: ActiveIncident, contacts: Contact[], seconds: number): Promise<void> {
    this.timeline.record('ringing', `Ringing ${nameList(contacts)}`, incident.id, { contacts: contacts.map((c) => c.id) });
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.hangUpExcept(incident, null);
        resolve();
      }, seconds * 1000 + DECIDE_MS);
      incident.waitingFor = new Set(contacts.map((c) => c.id));
      incident.finishStep = () => {
        clearTimeout(timer);
        resolve();
      };
      for (const contact of contacts) void this.ringOne(incident, contact, seconds);
    });
  }

  private async ringOne(incident: ActiveIncident, contact: Contact, seconds: number): Promise<void> {
    try {
      const callId = await this.phone.ringContact(incident.id, contact, seconds);
      if (incident.status === 'ringing') {
        incident.calls.set(contact.id, callId);
        return;
      }
      // Someone took charge while this call was being placed.
      incident.hungUp.add(callId);
      await this.phone.hangUp(callId);
    } catch (err) {
      this.problem(`Couldn't call ${contact.name}`, err, incident);
      if (incident.status === 'ringing') this.contactDone(incident, contact.id);
    }
  }

  private contactDone(incident: ActiveIncident, contactId: string): void {
    incident.waitingFor.delete(contactId);
    if (incident.waitingFor.size === 0) incident.finishStep();
  }

  /** The person in charge dropped off before reaching the parent: start over. */
  private resumeRinging(incident: ActiveIncident, contact: Contact): void {
    this.timeline.record('problem', `${contact.name} hung up before being connected`, incident.id);
    incident.claimedBy = null;
    incident.status = 'ringing';
    if (incident.restarts++ < MAX_RESTARTS) void this.ringFamily(incident);
    else this.nobodyAnswered(incident);
  }

  private nobodyAnswered(incident: ActiveIncident): void {
    incident.status = 'unanswered';
    const line = this.lineFor(incident);

    if (incident.kind === 'talk') {
      const contact = incident.plan.steps[0]?.contacts[0];
      if (!contact) return;
      this.timeline.record('problem', `${contact.name} did not answer`, incident.id);
      this.text(incident, [contact], this.callBackText());
      line?.say({
        hi: `${contact.name} ने अभी फ़ोन नहीं उठाया। मैं उन्हें message भेज रही हूँ कि आपको वापस call करें।`,
        en: `${contact.name} didn't answer just now. I'm sending a message asking them to call you back.`,
      });
      return;
    }

    this.timeline.record('unanswered', 'Nobody in the family answered', incident.id);
    this.text(
      incident,
      this.family.contacts,
      `Huddle URGENT: nobody answered for ${this.parentName}. ${incident.summary} Please call him now on ${this.family.parent.phone}.`,
    );
    line?.say({
      hi: 'अभी परिवार में किसी ने फ़ोन नहीं उठाया। मैं सबको message भेज रही हूँ। अगर आपको चोट लगी है तो कृपया 112 पर call कीजिए, या पड़ोसी को आवाज़ दीजिए।',
      en: "Nobody in the family has answered yet. I'm sending everyone a message. If you are hurt, please call 112, or call out to a neighbour.",
    });
  }

  private hangUpExcept(incident: ActiveIncident, keepContactId: string | null): void {
    for (const [contactId, callId] of incident.calls) {
      if (contactId === keepContactId) continue;
      incident.calls.delete(contactId);
      incident.hungUp.add(callId);
      this.phone.hangUp(callId).catch((err: unknown) => {
        this.problem("Couldn't hang up a call", err, incident);
      });
    }
  }

  /** Sends SMS without holding anything up. Delivery isn't certain, so the timeline has it too. */
  private text(incident: Incident | null, contacts: Contact[], message: string): void {
    for (const contact of contacts) {
      if (!contact.phone) continue;
      this.phone.sms(contact, message).then(
        () => {
          this.timeline.record('sms', `To ${contact.name}: ${message}`, incident?.id, { contacts: [contact.id] });
        },
        (err: unknown) => {
          this.problem(`Couldn't text ${contact.name} "${message}"`, err, incident);
        },
      );
    }
  }

  private callBackText(): string {
    return `Huddle: ${this.parentName} wants to talk to you. Please call him back on ${this.family.parent.phone}.`;
  }

  private problem(what: string, err: unknown, incident: Incident | null): void {
    this.timeline.record('problem', `${what}: ${err instanceof Error ? err.message : String(err)}`, incident?.id);
  }

  private lineFor(incident: Incident): ParentLine | undefined {
    return incident.parentCallSid ? this.parentLines.get(incident.parentCallSid) : undefined;
  }

  private openIncident(callSid: string): ActiveIncident | undefined {
    return [...this.incidents.values()].find((i) => i.parentCallSid === callSid && isOpen(i));
  }

  private get parentName(): string {
    return this.family.parent.address;
  }
}

function isOpen(incident: Incident): boolean {
  return incident.status === 'ringing' || incident.status === 'claimed' || incident.status === 'connected';
}
