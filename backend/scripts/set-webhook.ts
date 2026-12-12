// Points your Twilio phone number at this server, so you don't have to
// paste URLs into the Twilio Console every time ngrok gives you a new one.
//
// Usage: npm run webhook        (uses .env)
//        npm run webhook:trial  (uses .env.trial)
//        npm run webhook:paid   (uses .env.paid)

import twilio from 'twilio';

const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, PUBLIC_URL } = process.env;

if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_PHONE_NUMBER || !PUBLIC_URL) {
  console.error('Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER and PUBLIC_URL first.');
  process.exit(1);
}

const base = PUBLIC_URL.replace(/\/$/, '');
const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);

const [number] = await client.incomingPhoneNumbers.list({ phoneNumber: TWILIO_PHONE_NUMBER, limit: 1 });
if (!number) {
  console.error(`${TWILIO_PHONE_NUMBER} is not a number on this Twilio account.`);
  process.exit(1);
}

await client.incomingPhoneNumbers(number.sid).update({
  voiceUrl: `${base}/voice/incoming`,
  voiceMethod: 'POST',
  statusCallback: `${base}/voice/status`,
  statusCallbackMethod: 'POST',
});

console.log(`${TWILIO_PHONE_NUMBER} now sends calls to ${base}/voice/incoming`);
