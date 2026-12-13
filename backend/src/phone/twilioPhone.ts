import twilio from 'twilio';
import type { Phone } from '../care/engine.js';
import { config } from '../config.js';
import type { Contact, Family } from '../family/family.js';

const { VoiceResponse } = twilio.twiml;

/** Longest any call may last, so a forgotten call can't use up the credit. */
const MAX_CALL_SECONDS = 30 * 60;
const HOUR_MS = 60 * 60 * 1000;

/** Makes real calls and sends real SMS through Twilio. */
export class TwilioPhone implements Phone {
  private readonly client = twilio(config.twilio.accountSid, config.twilio.authToken);
  private recentCalls: number[] = [];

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

  async sayAndHangUp(callId: string, text: string): Promise<void> {
    const response = new VoiceResponse();
    response.say({ voice: 'Polly.Aditi', language: 'en-IN' }, text);
    await this.client.calls(callId).update({ twiml: response.toString() });
  }

  async hangUp(callId: string): Promise<void> {
    await this.client.calls(callId).update({ status: 'completed' });
  }

  async sms(contact: Contact, text: string): Promise<void> {
    await this.client.messages.create({ to: contact.phone, from: config.twilio.phoneNumber, body: text });
  }

  private async call(to: string, answerPath: string, statusPath: string, ringSeconds: number): Promise<string> {
    this.checkHourlyLimit();
    const call = await this.client.calls.create({
      to,
      from: config.twilio.phoneNumber,
      url: config.publicUrl + answerPath,
      statusCallback: config.publicUrl + statusPath,
      statusCallbackEvent: ['completed'],
      timeout: ringSeconds,
      timeLimit: MAX_CALL_SECONDS,
    });
    return call.sid;
  }

  /** A bug that keeps calling would drain the account, so calls per hour are capped. */
  private checkHourlyLimit(): void {
    const now = Date.now();
    this.recentCalls = this.recentCalls.filter((at) => now - at < HOUR_MS);
    if (this.recentCalls.length >= config.maxCallsPerHour) {
      throw new Error(`Hourly limit of ${String(config.maxCallsPerHour)} calls reached (MAX_CALLS_PER_HOUR)`);
    }
    this.recentCalls.push(now);
  }
}
