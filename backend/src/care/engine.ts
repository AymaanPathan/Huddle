import type { Situation } from '../ai/tools.js';
import { findContact, nameList } from '../family/family.js';
import type { Contact, Family } from '../family/family.js';
import type { Timeline } from '../timeline.js';
import type { Huddle, HuddleStatus, HuddleStore, HuddleType } from './huddles.js';
import { pickHelpers } from './needs.js';
import type { Need } from './needs.js';
import { phrases, toParent } from './phrases.js';
import type { Language, Line } from './phrases.js';
import { quietRule, ringPlan } from './plan.js';
import type { CarePlan, EmergencyKind, RingPlan, Trigger } from './plan.js';

/** What the engine needs from the phone system. Twilio in production, a fake in tests. */
export interface Phone {
  /** Calls a contact about an incident. Resolves with the call's id. */
  ringContact(incidentId: string, contact: Contact, seconds: number): Promise<string>;
  /** Calls the parent and puts them straight into the incident's conference. */
  callParentIntoConference(incidentId: string): Promise<void>;
  /** Interrupts a live call with a spoken message, then hangs up. */
  sayAndHangUp(callId: string, text: string, language: Language): Promise<void>;
  hangUp(callId: string): Promise<void>;
  sms(contact: Contact, text: string): Promise<void>;
}

/** The parent's live call with the AI. */
export interface ParentLine {
  /** Has the AI say something as soon as it isn't talking. */
  say(text: Line): void;
  /** Ends the AI conversation and moves the parent into the incident's conference. */
  moveToConference(incidentId: string): void;
}

/** What came of something the AI reported. */
export interface Outcome {
  /** What the AI should know about it. */
  note: string;
  /** Said to the parent word for word, in place of the AI's own reply. */
  say?: Line;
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
  summaryHindi: string;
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
/** After a restart, an emergency this recent is picked up again. An older one goes to everyone as a text. */
const STILL_FRESH_MS = 10 * 60_000;

/**
 * Runs the care plan when something happens: rings the family in order, lets
 * the first person to press 1 take charge, joins them to the parent, and
 * texts everyone else.
 */
export class CareEngine {
  private readonly incidents = new Map<string, ActiveIncident>();
  private readonly parentLines = new Map<string, ParentLine>();
  /** Calls in which he has been asked which of two similar medicines he means. */
  private readonly askedWhich = new Set<string>();

  constructor(
    private readonly family: Family,
    private readonly currentPlan: () => CarePlan,
    private readonly phone: Phone,
    private readonly timeline: Timeline,
    private readonly huddles: HuddleStore,
    private readonly now: () => Date = () => new Date(),
    /** Which of the family's workflows decides this kind of call, for the activity page. */
    private readonly workflowFor: (trigger: Trigger) => { id: string; name: string } | null = () => null,
  ) {}

  // ── The parent's call ──────────────────────────────────────

  parentConnected(callSid: string, line: ParentLine): void {
    this.parentLines.set(callSid, line);
  }

  parentDisconnected(callSid: string): void {
    this.parentLines.delete(callSid);
    this.askedWhich.delete(callSid);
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

  /** Acts on what the AI understood. */
  report(callSid: string, situation: Situation): Outcome {
    const { category, summary, person_requested: person } = situation;
    this.timeline.record('situation', `${category} (${situation.urgency}): ${summary} State: ${situation.parent_state}`, null, {
      category,
      summary,
      state: situation.parent_state,
    });

    switch (category) {
      case 'emergency_fall':
        return this.reportEmergency(callSid, 'emergency', situation);
      case 'emergency_medical':
        return this.reportEmergency(callSid, 'medical', situation);
      case 'medicine':
      case 'ride':
      case 'bill':
      case 'doctor_visit':
      case 'errand':
      case 'lonely':
        return this.reportNeed(callSid, category, situation);
      case 'wants_to_talk':
        return this.reportWantsToTalk(callSid, person);
      case 'unwell_non_urgent':
        return { note: 'Recorded for the family to see. Nobody is being called. Keep talking with him kindly.' };
      case 'casual_chat':
        return { note: 'Recorded.' };
    }
  }

  /** The parent can't be reached: a missed call and no answer after, or check-in calls not answered. */
  parentUnreachable(summary: string, hindi = `${this.parentName} ने missed call दिया, पर अब फ़ोन नहीं उठा रहे हैं।`): void {
    if ([...this.incidents.values()].some((i) => i.kind === 'emergency' && isOpen(i))) return;
    this.start('emergency', null, summary, hindi, ringPlan(this.currentPlan(), this.family, 'emergency', this.now()));
  }

  /** After a restart: an emergency that was still ringing must not be forgotten. */
  resume(): void {
    for (const huddle of this.huddles.unfinished()) {
      if (huddle.status === 'connected') this.huddles.update(huddle.id, { status: 'taken' });
      if (huddle.status !== 'finding') continue;
      if (huddle.type !== 'emergency' && huddle.type !== 'medical') {
        this.huddles.update(huddle.id, { status: 'waiting' });
        continue;
      }
      const plan = ringPlan(this.currentPlan(), this.family, huddle.type, this.now());
      const isFresh = this.now().getTime() - Date.parse(huddle.createdAt) < STILL_FRESH_MS;
      this.timeline.record('problem', 'Huddle restarted while the family was being called', huddle.id);
      const incident = this.track(huddle, isFresh ? plan : { steps: [], textNow: [] });
      void this.ringFamily(incident);
    }
  }

  // ── The family's web page ──────────────────────────────────

  /** Someone will take care of it. Returns what is in the way, if anything. */
  take(huddleId: string, contact: Contact): string | null {
    const huddle = this.huddles.get(huddleId);
    if (!huddle || isOver(huddle)) return 'This is already finished.';
    if (this.isBusy(huddle)) return 'Huddle is calling the family about this right now.';
    if (huddle.owner === contact.id) return null;
    this.huddles.update(huddleId, { status: 'taken', owner: contact.id });
    this.timeline.record('claimed', `${contact.name} is taking care of it`, huddleId, { contacts: [contact.id] });
    return null;
  }

  finish(huddleId: string, contact: Contact): string | null {
    const huddle = this.huddles.get(huddleId);
    if (!huddle || isOver(huddle)) return 'This is already finished.';
    if (this.isBusy(huddle)) return 'Huddle is calling the family about this right now.';
    this.huddles.update(huddleId, { status: 'done', owner: huddle.owner ?? contact.id });
    this.timeline.record('resolved', `${contact.name} marked it as done`, huddleId, { contacts: [contact.id] });
    return null;
  }

  private isBusy(huddle: Huddle): boolean {
    const incident = this.incidents.get(huddle.id);
    return incident !== undefined && isOpen(incident);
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

    incident.claimedBy = contact;
    this.setStatus(incident, 'claimed');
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
    this.setStatus(incident, 'connected');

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
    this.setStatus(incident, 'closed');
    this.timeline.record('unreachable', `${this.parentName} did not answer. Told ${contact.name} to check on him`, incident.id, { contacts: [contact.id] });

    const callId = incident.calls.get(contact.id);
    if (!callId) return;
    const warning = phrases.parentNotAnswering(this.parentName, this.family.parent, contact.language);
    this.phone.sayAndHangUp(callId, warning, contact.language).catch((err: unknown) => {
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
    this.setStatus(incident, 'closed');
    this.timeline.record('closed', `Call with ${incident.claimedBy?.name ?? 'the family'} ended`, incident.id);
  }

  // ── Internals ──────────────────────────────────────────────

  private reportEmergency(callSid: string, kind: EmergencyKind, { summary, summary_hindi: hindi }: Situation): Outcome {
    const open = this.openIncident(callSid);
    if (open?.kind === 'emergency') {
      const isWorse = kind === 'medical' && this.huddles.get(open.id)?.type !== 'medical';
      open.summary = summary;
      open.summaryHindi = hindi;
      this.huddles.update(open.id, { summary, summaryHindi: hindi, ...(kind === 'medical' && { type: kind }) });
      return {
        note: 'The family alert is already running and now has this information. Stay with him. If he may need an ambulance, tell him to call 112.',
        ...(isWorse && { say: toParent.call112 }),
      };
    }
    if (open) {
      // He had asked to talk to someone. The emergency comes first.
      open.status = 'closed';
      this.huddles.update(open.id, { status: 'cancelled' });
      this.hangUpExcept(open, null);
      open.finishStep();
    }

    const plan = ringPlan(this.currentPlan(), this.family, kind, this.now());
    const incident = this.start(kind, callSid, summary, hindi, plan);
    const ringing = incident.plan.steps[0]?.contacts ?? [];
    return {
      note:
        ringing.length > 0
          ? `Now ringing ${nameList(ringing)}. Nobody has answered yet, so don't say anyone is coming. The system will tell him when someone answers.`
          : 'Nobody in the family can be called right now. Stay with him.',
      say: toParent.emergency(
        kind === 'medical',
        ringing.map((c) => c.name),
      ),
    };
  }

  private reportWantsToTalk(callSid: string, person: string | null): Outcome {
    if (this.openIncident(callSid)) return { note: 'A family call is already in progress. Tell him it is being arranged.' };
    if (!person) return { note: 'Ask him who he would like to talk to, then report again with the name.' };
    const contact = findContact(this.family, person);
    if (!contact) return { note: `"${person}" is not in his contacts. He can be connected to: ${nameList(this.family.contacts)}.` };
    if (!contact.phone) return { note: `${contact.name} has no phone number saved, so they can't be called. Tell him that kindly.` };

    if (quietRule(this.currentPlan(), contact, this.now())) {
      this.text(null, [contact], this.callBackText());
      return { note: `It is night where ${contact.name} lives, so they are being texted to call him back. Tell him that.` };
    }
    this.start('talk', callSid, `${this.parentName} wants to talk to ${contact.name}.`, `${this.parentName} ${contact.name} से बात करना चाहते हैं।`, {
      steps: [{ contacts: [contact], seconds: 30 }],
      textNow: [],
    });
    return { note: `Calling ${contact.name} now. Tell him you are trying, and keep him company. The system will connect them if ${contact.name} answers.`, say: toParent.callingTo(contact.name) };
  }

  /** Something the parent needs that isn't an emergency: saved for the family, and the best person is asked. */
  private reportNeed(callSid: string, need: Need, situation: Situation): Outcome {
    const { urgency, item: reported, due } = situation;
    const similar = need === 'medicine' ? this.similarMedicines(callSid, reported) : [];
    const item = similar.length > 0 ? null : reported;
    const which = similar.length > 0 ? toParent.whichOf(similar) : toParent.whichMedicine;
    // The AI's own summary would name the medicine it guessed.
    const summary = similar.length > 0 ? `${this.parentName} needs medicine: ${similar.join(' or ')}.` : situation.summary;
    const summaryHindi = similar.length > 0 ? `${this.parentName} को दवाई चाहिए: ${similar.join(' या ')}।` : situation.summary_hindi;
    const missing = need === 'medicine' && !item ? ' Ask him which medicine, then report it again with its name.' : '';
    const before = this.huddles.same(need, item, callSid);
    if (before) {
      const details = { summary, summaryHindi, urgency, item: item ?? before.item, due: due ?? before.due };
      const learned = details.item !== before.item || details.due !== before.due;
      this.huddles.update(before.id, details);
      if (learned) this.timeline.record('need', `${this.parentName} added: ${[item, due].filter(Boolean).join(', ')}`, before.id);
      const owner = before.owner ? findContact(this.family, before.owner) : undefined;
      const asked = findContact(this.family, before.helpers[0] ?? '');
      // Whoever was asked got a text without this detail.
      if (learned && asked) {
        this.askAbout(before.id, asked);
        if (!owner) return { note: `${asked.name} is being sent a text about it. Nobody has agreed yet.`, say: toParent.asked(asked.name) };
      }
      if (!details.item && missing) return { note: `Already saved for the family to see.${missing}`, say: which };
      if (owner) return { note: `This is already being taken care of by ${owner.name}. Tell him that.` };
      return { note: `This is already saved${asked ? `, and ${asked.name} has been sent a text` : ''}. Nobody has agreed to it yet. Tell him that.` };
    }

    const helpers = pickHelpers(this.currentPlan(), this.family, need, this.now()).map((h) => h.contact);
    const huddle = this.huddles.open({
      type: need,
      urgency,
      summary,
      summaryHindi,
      item,
      due,
      status: 'waiting',
      owner: null,
      helpers: helpers.map((c) => c.id),
      callSid,
      workflow: this.workflowFor(need),
    });
    this.timeline.record('need', summary, huddle.id);
    const [first] = helpers;
    if (!first) return { note: `Saved for the family to see. Nobody has a phone number saved, so nobody was asked. Tell him the family will see it.${missing}` };
    // Without the medicine's name the text would be no use. It is sent when he says it.
    if (missing) return { note: `Saved for the family to see.${missing}`, say: which };
    this.askAbout(huddle.id, first);
    return {
      note: `Saved for the family to see, and ${first.name} is being sent a text about it. Nobody has agreed yet, so don't promise anything.`,
      say: toParent.asked(first.name),
    };
  }

  /**
   * Two medicines for the same thing: the AI tends to pick one. The wrong
   * medicine is worse than one more question, so he is asked once per call.
   */
  private similarMedicines(callSid: string, item: string | null): string[] {
    const { medicines } = this.family.parent;
    const meant = medicines.find((m) => item?.toLowerCase().includes(m.name.toLowerCase()));
    if (!meant?.usedFor || this.askedWhich.has(callSid)) return [];
    const similar = medicines.filter((m) => m.usedFor.toLowerCase() === meant.usedFor.toLowerCase());
    if (similar.length < 2) return [];
    this.askedWhich.add(callSid);
    return similar.map((m) => m.name);
  }

  private askAbout(huddleId: string, contact: Contact): void {
    const huddle = this.huddles.get(huddleId);
    if (!huddle) return;
    const { parent } = this.family;
    const isPickup = huddle.type === 'medicine' || huddle.type === 'errand';
    // Longer texts cost more, so nothing is said twice.
    const isNew = (detail: string): boolean => !huddle.summary.toLowerCase().includes(detail.toLowerCase());
    const parts = [
      `Huddle: ${huddle.summary}`,
      huddle.item && isNew(huddle.item) && `What: ${huddle.item}.`,
      huddle.due && isNew(huddle.due) && `When: ${huddle.due}.`,
      huddle.type === 'medicine' && parent.pharmacy && `Pharmacy: ${parent.pharmacy}.`,
      isPickup && parent.home && `Bring to: ${parent.home}.`,
      isPickup && parent.payment && `Payment: ${parent.payment}.`,
      `Can you help? Please call ${parent.address}: ${parent.phone}`,
    ];
    this.text(huddle, [contact], parts.filter(Boolean).join(' '));
  }

  private start(type: Extract<HuddleType, EmergencyKind | 'talk'>, parentCallSid: string | null, summary: string, hindi: string, plan: RingPlan): ActiveIncident {
    const kind = type === 'talk' ? 'talk' : 'emergency';
    const huddle = this.huddles.open({
      type,
      urgency: kind === 'emergency' ? 'urgent' : 'today',
      summary,
      summaryHindi: hindi,
      item: null,
      due: null,
      status: 'finding',
      owner: null,
      helpers: plan.steps.flatMap((step) => step.contacts.map((c) => c.id)),
      callSid: parentCallSid,
      workflow: type === 'talk' ? this.workflowFor('wants_to_talk') : (this.workflowFor(type) ?? this.workflowFor('emergency')),
    });
    const incident = this.track(huddle, plan);

    if (kind === 'emergency') {
      this.timeline.record('emergency', summary, incident.id);
      this.text(incident, plan.textNow, `Huddle: ${summary} The family is being called now.`);
    }
    void this.ringFamily(incident);
    return incident;
  }

  /** The live side of a huddle: who is being called right now. */
  private track(huddle: Huddle, plan: RingPlan): ActiveIncident {
    const steps = plan.steps
      .map((step) => ({ ...step, contacts: step.contacts.filter((c) => c.phone) }))
      .filter((step) => step.contacts.length > 0);
    const incident: ActiveIncident = {
      id: huddle.id,
      kind: huddle.type === 'talk' ? 'talk' : 'emergency',
      summary: huddle.summary,
      summaryHindi: huddle.summaryHindi,
      startedAt: new Date(huddle.createdAt),
      status: 'ringing',
      claimedBy: null,
      parentCallSid: huddle.callSid,
      plan: { steps, textNow: plan.textNow },
      calls: new Map(),
      hungUp: new Set(),
      waitingFor: new Set(),
      finishStep: () => undefined,
      currentStep: 0,
      restarts: 0,
    };
    this.incidents.set(incident.id, incident);
    return incident;
  }

  /** Saved at once, so a restart knows where things stood. */
  private setStatus(incident: ActiveIncident, status: IncidentStatus): void {
    incident.status = status;
    const saved: Record<IncidentStatus, HuddleStatus> = {
      ringing: 'finding',
      claimed: 'finding',
      connected: 'connected',
      unanswered: 'waiting',
      // Reaching him isn't the same as him being fine. The family marks that.
      closed: incident.kind === 'emergency' ? 'taken' : 'done',
    };
    this.huddles.update(incident.id, { status: saved[status], owner: incident.claimedBy?.id ?? null });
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
    this.setStatus(incident, 'ringing');
    if (incident.restarts++ < MAX_RESTARTS) void this.ringFamily(incident);
    else this.nobodyAnswered(incident);
  }

  private nobodyAnswered(incident: ActiveIncident): void {
    this.setStatus(incident, 'unanswered');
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
  private text(incident: { id: string } | null, contacts: Contact[], message: string): void {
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

  private problem(what: string, err: unknown, incident: { id: string } | null): void {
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

function isOver(huddle: Huddle): boolean {
  return huddle.status === 'done' || huddle.status === 'cancelled';
}
