import twilio from 'twilio';
import type { Phone } from '../care/engine.js';
import { VOICE } from '../care/phrases.js';
import type { Language } from '../care/phrases.js';
import { config } from '../config.js';
import type { ParentCall } from '../care/scheduler.js';
import type { Contact, Family } from '../family/family.js';

const { VoiceResponse } = twilio.twiml;

const HOUR_MS = 60 * 60 * 1000;

const client = twilio(config.twilio.accountSid, config.twilio.authToken);
/** Shared by every circle: the limits protect one Twilio account. */
const recent = { calls: [] as number[], texts: [] as number[] };

/** Makes real calls and sends real SMS through Twilio, for one circle. */
export class TwilioPhone implements Phone {
  constructor(
    private readonly circleId: string,
    private readonly family: Family,
  ) {}

  async ringContact(incidentId: string, contact: Contact, seconds: number): Promise<string> {
    const query = this.query({ incident: incidentId, contact: contact.id });
    return this.call(contact.phone, `/family/answer?${query}`, `/family/status?${query}`, seconds);
  }

  /** Calls the parent and connects them to the AI. */
  async callParent({ attempt, run }: ParentCall): Promise<string> {
    const query = this.query({ attempt: String(attempt), ...(run && { run }) });
    return this.call(this.family.parent.phone, `/voice/talk?${query}`, `/voice/callback-status?${query}`, 30);
  }

  async callParentIntoConference(incidentId: string): Promise<void> {
    const query = this.query({ incident: incidentId });
    await this.call(this.family.parent.phone, `/voice/join?${query}`, `/voice/join-status?${query}`, 30);
  }

  async sayAndHangUp(callId: string, text: string, language: Language): Promise<void> {
    const response = new VoiceResponse();
    response.say(VOICE[language], text);
    await client.calls(callId).update({ twiml: response.toString() });
  }

  async hangUp(callId: string): Promise<void> {
    await client.calls(callId).update({ status: 'completed' });
  }

  async sms(contact: Contact, text: string): Promise<void> {
    if (!config.sendSms) throw new Error('texts are turned off (SEND_SMS=false)');
    this.checkHourlyLimit('texts', config.maxTextsPerHour, 'MAX_TEXTS_PER_HOUR');
    await client.messages.create({ to: contact.phone, from: config.twilio.phoneNumber, body: text });
  }

  private async call(to: string, answerPath: string, statusPath: string, ringSeconds: number): Promise<string> {
    this.checkHourlyLimit('calls', config.maxCallsPerHour, 'MAX_CALLS_PER_HOUR');
    const call = await client.calls.create({
      to,
      from: config.twilio.phoneNumber,
      url: config.publicUrl + answerPath,
      statusCallback: config.publicUrl + statusPath,
      statusCallbackEvent: ['completed'],
      timeout: ringSeconds,
      timeLimit: config.maxCallMinutes * 60,
    });
    return call.sid;
  }

  /** A bug that keeps calling or texting would drain the account, so both are capped. */
  private checkHourlyLimit(what: 'calls' | 'texts', limit: number, setting: string): void {
    const now = Date.now();
    recent[what] = recent[what].filter((at) => now - at < HOUR_MS);
    if (recent[what].length >= limit) throw new Error(`Hourly limit of ${String(limit)} ${what} reached (${setting})`);
    recent[what].push(now);
  }

  /** Every call Huddle makes says which circle it is about. */
  private query(values: Record<string, string>): string {
    return new URLSearchParams({ circle: this.circleId, ...values }).toString();
  }
}
