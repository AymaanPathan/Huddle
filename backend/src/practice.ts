import { CallAgent } from './ai/agent.js';
import { welcomeGreeting } from './ai/prompts.js';
import type { AiProvider } from './ai/providers/types.js';
import type { CareEngine, Phone } from './care/engine.js';
import { phrases } from './care/phrases.js';
import type { Contact, Family } from './family/family.js';
import type { Timeline } from './timeline.js';

/** A helper's pretend phone. */
export interface PracticeCall {
  contactId: string;
  state: 'ringing' | 'briefing' | 'talking';
  /** What they hear right now. */
  hears: string;
}

export interface PracticeState {
  /** The parent is on a pretend call with the AI. */
  onCall: boolean;
  thinking: boolean;
  calls: PracticeCall[];
}

interface LiveCall extends PracticeCall {
  callId: string;
  incidentId: string;
  contact: Contact;
  timer: NodeJS.Timeout;
}

const BRIEFING_MS = 4000;

/**
 * The whole product without a phone bill: the family page plays every phone.
 * Someone types as the parent, the real AI answers, and helpers "press 1" on
 * the page. Everything behind it is the real thing.
 */
export class Practice implements Phone {
  private readonly calls = new Map<string, LiveCall>();
  private parentCall: { sid: string; agent: CallAgent } | null = null;
  private thinking = false;
  private count = 0;
  private engine!: CareEngine;
  private timeline!: Timeline;

  constructor(
    private readonly family: Family,
    private readonly provider: AiProvider,
  ) {}

  connect(engine: CareEngine, timeline: Timeline): void {
    this.engine = engine;
    this.timeline = timeline;
  }

  state(): PracticeState {
    const calls = [...this.calls.values()].map(({ contactId, state, hears }) => ({ contactId, state, hears }));
    return { onCall: this.parentCall !== null, thinking: this.thinking, calls };
  }

  // ── The parent ─────────────────────────────────────────────

  callHuddle(): void {
    if (this.parentCall || this.engine.parentIsOnCall()) return;
    const { family, timeline, engine } = this;
    const sid = `CA-practice-${String(Date.now())}`;
    const greeting = welcomeGreeting(family, family.parent.language === 'hi' ? 'hi-IN' : 'en-US');
    const agent = new CallAgent({
      callSid: sid,
      family,
      isParent: true,
      greeting,
      provider: this.provider,
      onSituation: (situation) => engine.report(sid, situation),
      onSwitchLanguage: () => undefined,
    });
    this.parentCall = { sid, agent };
    timeline.record('call', `${family.parent.address} is talking to the AI`);
    timeline.said(sid, 'huddle', greeting);
    engine.parentConnected(sid, {
      say: (text) => {
        const line = text[family.parent.language];
        timeline.said(sid, 'huddle', line);
        agent.addSpoken(line);
      },
      moveToConference: () => {
        this.endParentCall();
      },
    });
  }

  async parentSays(text: string): Promise<void> {
    const call = this.parentCall;
    if (!call || this.thinking) return;
    this.timeline.said(call.sid, 'parent', text);
    this.setThinking(true);
    let reply = '';
    try {
      await call.agent.respond(text, (token) => (reply += token));
    } finally {
      this.setThinking(false);
    }
    if (reply.trim()) this.timeline.said(call.sid, 'huddle', reply.trim());
  }

  parentHangsUp(): void {
    if (!this.parentCall) return;
    this.endParentCall();
    this.timeline.record('call', `The call with ${this.family.parent.address} ended`);
  }

  private endParentCall(): void {
    const call = this.parentCall;
    this.parentCall = null;
    call?.agent.interrupt();
    if (call) this.engine.parentDisconnected(call.sid);
  }

  // ── The helpers ────────────────────────────────────────────

  press1(contactId: string): void {
    const call = this.calls.get(contactId);
    const incident = call && this.engine.incident(call.incidentId);
    if (!call || !incident || call.state !== 'ringing' || !this.engine.claim(call.incidentId, contactId)) return;
    clearTimeout(call.timer);
    call.state = 'briefing';
    call.hears = phrases.briefing(incident, call.contact.language);
    call.timer = setTimeout(() => {
      call.state = 'talking';
      call.hears = '';
      this.engine.join(call.incidentId);
      this.timeline.changed();
    }, BRIEFING_MS);
    this.timeline.changed();
  }

  /** Declines a ringing call, or hangs up a live one. */
  hangUpHelper(contactId: string): void {
    const call = this.calls.get(contactId);
    if (call) this.end(call, call.state === 'ringing' ? 'no-answer' : 'completed');
  }

  private end(call: LiveCall, status: string): void {
    clearTimeout(call.timer);
    this.calls.delete(call.contactId);
    this.engine.contactCallEnded(call.incidentId, call.contactId, call.callId, status);
    this.timeline.changed();
  }

  // ── What the engine asks of a phone system ─────────────────

  ringContact(incidentId: string, contact: Contact, seconds: number): Promise<string> {
    const incident = this.engine.incident(incidentId);
    const call: LiveCall = {
      contactId: contact.id,
      state: 'ringing',
      hears: incident ? phrases.question(incident, this.family.parent.address, contact.language) : '',
      callId: `CA-${contact.id}-${String(++this.count)}`,
      incidentId,
      contact,
      timer: setTimeout(() => {
        this.end(call, 'no-answer');
      }, seconds * 1000),
    };
    this.calls.set(contact.id, call);
    this.timeline.changed();
    return Promise.resolve(call.callId);
  }

  hangUp(callId: string): Promise<void> {
    for (const call of this.calls.values()) {
      if (call.callId !== callId) continue;
      clearTimeout(call.timer);
      this.calls.delete(call.contactId);
    }
    this.timeline.changed();
    return Promise.resolve();
  }

  callParent = (): Promise<string> => Promise.resolve('CA-parent');
  callParentIntoConference(incidentId: string): Promise<void> {
    this.timeline.record('connected', `${this.family.parent.address} answered the call`, incidentId);
    return Promise.resolve();
  }
  sayAndHangUp = (callId: string): Promise<void> => this.hangUp(callId);
  sms = (): Promise<void> => Promise.resolve();

  private setThinking(value: boolean): void {
    this.thinking = value;
    this.timeline.changed();
  }
}
