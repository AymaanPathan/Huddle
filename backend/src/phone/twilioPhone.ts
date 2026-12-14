import twilio from 'twilio';
import type { Phone } from '../care/engine.js';
import { VOICE } from '../care/phrases.js';
import type { Language } from '../care/phrases.js';
import { config } from '../config.js';
import type { Contact, Family } from '../family/family.js';

const { VoiceResponse } = twilio.twiml;

const HOUR_MS = 60 * 60 * 1000;

/** Makes real calls and sends real SMS through Twilio. */
export class TwilioPhone implements Phone {
  private readonly client = twilio(config.twilio.accountSid, config.twilio.authToken);
  private readonly recent = { calls: [] as number[], texts: [] as number[] };

  constructor(private readonly family: Family) {}

  async ringContact(incidentId: string, contact: Contact, seconds: number): Promise<string> {
    const query = new URLSearchParams({ incident: incidentId, contact: contact.id }).toString();
    return this.call(contact.phone, `/family/answer?${query}`, `/family/status?${query}`, seconds);
  }

  /** Calls the parent and connects them to the AI. */
  async callParent(attempt: number): Promise<string> {
    return this.call(this.family.parent.phone, '/voice/talk', `/voice/callback-status?attempt=${String(attempt)}`, 30);
  }

  async callParentIntoConference(incidentId: string): Promise<void> {
    const query = new URLSearchParams({ incident: incidentId }).toString();
    await this.call(this.family.parent.phone, `/voice/join?${query}`, `/voice/join-status?${query}`, 30);
  }

  async sayAndHangUp(callId: string, text: string, language: Language): Promise<void> {
    const response = new VoiceResponse();
    response.say(VOICE[language], text);
    await this.client.calls(callId).update({ twiml: response.toString() });
  }

  async hangUp(callId: string): Promise<void> {
    await this.client.calls(callId).update({ status: 'completed' });
  }

  async sms(contact: Contact, text: string): Promise<void> {
    if (!config.sendSms) throw new Error('texts are turned off (SEND_SMS=false)');
    this.checkHourlyLimit('texts', config.maxTextsPerHour, 'MAX_TEXTS_PER_HOUR');
    await this.client.messages.create({ to: contact.phone, from: config.twilio.phoneNumber, body: text });
  }

  private async call(to: string, answerPath: string, statusPath: string, ringSeconds: number): Promise<string> {
    this.checkHourlyLimit('calls', config.maxCallsPerHour, 'MAX_CALLS_PER_HOUR');
    const call = await this.client.calls.create({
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
    this.recent[what] = this.recent[what].filter((at) => now - at < HOUR_MS);
    if (this.recent[what].length >= limit) throw new Error(`Hourly limit of ${String(limit)} ${what} reached (${setting})`);
    this.recent[what].push(now);
  }
}
