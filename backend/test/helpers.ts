import type { Situation } from '../src/ai/tools.js';
import type { ParentLine, Phone } from '../src/care/engine.js';
import { CareEngine } from '../src/care/engine.js';
import { defaultPlan } from '../src/care/plan.js';
import type { ParentCall } from '../src/care/scheduler.js';
import type { CarePlan } from '../src/care/plan.js';
import { openDatabase } from '../src/db.js';
import { FamilySchema } from '../src/family/family.js';
import type { Contact, Family } from '../src/family/family.js';
import { HuddleStore } from '../src/care/huddles.js';
import { Timeline } from '../src/timeline.js';

// Keeps test output readable.
console.log = () => undefined;
console.error = () => undefined;

export const family: Family = FamilySchema.parse({
  parent: { name: 'Ramesh Patel', address: 'Ramesh-ji', city: 'Vadodara', timeZone: 'Asia/Kolkata', phone: '+915550000001' },
  contacts: [
    { id: 'priya', name: 'Priya', relation: 'daughter', city: 'Ahmedabad', timeZone: 'Asia/Kolkata', phone: '+915550000002' },
    { id: 'rahul', name: 'Rahul', relation: 'son', city: 'San Jose', timeZone: 'America/Los_Angeles', phone: '+915550000003' },
    { id: 'mehta', name: 'Mehta-ji', relation: 'neighbour', city: 'Vadodara', timeZone: 'Asia/Kolkata', phone: '+915550000004' },
  ],
});

/** 8 pm in India, 6:30 am in California (Rahul is asleep). */
export const RAHUL_ASLEEP = new Date('2027-01-12T14:30:00Z');
/** 9:30 pm in India, 8 am in California (everyone is awake). */
export const ALL_AWAKE = new Date('2027-01-12T16:00:00Z');

/** Records what would have been called and texted. Never touches Twilio. */
export class FakePhone implements Phone {
  readonly rings: { incidentId: string; contactId: string; callId: string }[] = [];
  readonly hungUp: string[] = [];
  readonly texts: { to: string; text: string }[] = [];
  readonly parentCalls: string[] = [];
  readonly warnings: { callId: string; text: string }[] = [];
  readonly failFor = new Set<string>();
  /** Calls to the parent that Huddle started itself: call-backs, check-ins, reminders. */
  readonly parentRuns: ParentCall[] = [];

  callParent(call: ParentCall): Promise<string> {
    this.parentRuns.push(call);
    return Promise.resolve(`CA-parent-${String(this.parentRuns.length)}`);
  }

  ringContact(incidentId: string, contact: Contact): Promise<string> {
    if (this.failFor.has(contact.id)) return Promise.reject(new Error('number not reachable'));
    const callId = `CA-${contact.id}-${this.rings.length}`;
    this.rings.push({ incidentId, contactId: contact.id, callId });
    return Promise.resolve(callId);
  }
  callParentIntoConference(incidentId: string): Promise<void> {
    this.parentCalls.push(incidentId);
    return Promise.resolve();
  }
  sayAndHangUp(callId: string, text: string): Promise<void> {
    this.warnings.push({ callId, text });
    return Promise.resolve();
  }
  hangUp(callId: string): Promise<void> {
    this.hungUp.push(callId);
    return Promise.resolve();
  }
  sms(contact: Contact, text: string): Promise<void> {
    this.texts.push({ to: contact.id, text });
    return Promise.resolve();
  }

  get rung(): string[] {
    return this.rings.map((r) => r.contactId);
  }
  get texted(): string[] {
    return this.texts.map((t) => t.to);
  }
  lastCall(contactId: string): string {
    return this.rings.findLast((r) => r.contactId === contactId)?.callId ?? 'none';
  }
}

export class FakeLine implements ParentLine {
  readonly said: string[] = [];
  readonly conferences: string[] = [];
  say(text: { en: string }): void {
    this.said.push(text.en);
  }
  moveToConference(incidentId: string): void {
    this.conferences.push(incidentId);
  }
}

/** Lets pending promises finish. */
export const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

export function setup(options: { plan?: CarePlan; at?: Date; onLine?: boolean; family?: Family } = {}) {
  const members = options.family ?? family;
  const db = openDatabase(':memory:');
  const phone = new FakePhone();
  const line = new FakeLine();
  const log = new Timeline(db, 'c1');
  const huddles = new HuddleStore(db, 'c1', () => options.at ?? ALL_AWAKE);
  const engine = new CareEngine(
    members,
    () => options.plan ?? defaultPlan(members),
    phone,
    log,
    huddles,
    () => options.at ?? ALL_AWAKE,
  );
  if (options.onLine !== false) engine.parentConnected('CAdad', line);

  return {
    db,
    huddles,
    log,
    engine,
    phone,
    line,
    incidentId: (): string => phone.rings.at(-1)?.incidentId ?? 'none',
    /** A contact's call ends the way Twilio would report it. */
    end: (contactId: string, status = 'no-answer'): void => {
      const ring = phone.rings.findLast((r) => r.contactId === contactId);
      if (ring) engine.contactCallEnded(ring.incidentId, contactId, ring.callId, status);
    },
    timeline: (): string[] => db.prepare('SELECT text FROM timeline ORDER BY id').all().map((row) => String(row.text)),
  };
}

export function situation(overrides: Partial<Situation> = {}): Situation {
  return {
    category: 'emergency_fall',
    urgency: 'urgent',
    summary: 'Ramesh-ji fell in the bathroom.',
    summary_hindi: 'Ramesh-ji bathroom में गिर गए हैं।',
    item: null,
    due: null,
    parent_state: 'awake',
    person_requested: null,
    language: 'hi',
    ...overrides,
  };
}
