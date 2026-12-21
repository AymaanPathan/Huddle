import twilio from 'twilio';
import { config } from '../config.js';
import type { SpacePhone } from '../spaces/phone.js';
import { checkHourlyLimit } from './limits.js';

const RING_SECONDS = 25;
/** Long enough to talk it over, short enough that a voicemail can't cost much. */
const MAX_SECONDS = 5 * 60;

/** Real texts and calls for live spaces. */
export function createTwilioSpacePhone(): SpacePhone {
  const client = twilio(config.twilio.accountSid, config.twilio.authToken);
  return {
    async text(to, body) {
      if (!config.sendSms) throw new Error('texts are turned off (SEND_SMS=false)');
      checkHourlyLimit('texts', config.maxTextsPerHour, 'MAX_TEXTS_PER_HOUR');
      await client.messages.create({ to, from: config.twilio.phoneNumber, body });
    },
    async call(to, about) {
      checkHourlyLimit('calls', config.maxCallsPerHour, 'MAX_CALLS_PER_HOUR');
      const query = new URLSearchParams(about).toString();
      await client.calls.create({
        to,
        from: config.twilio.phoneNumber,
        url: `${config.publicUrl}/spaces/ask?${query}`,
        statusCallback: `${config.publicUrl}/spaces/ask-status?${query}`,
        statusCallbackEvent: ['completed'],
        timeout: RING_SECONDS,
        timeLimit: MAX_SECONDS,
      });
    },
  };
}
