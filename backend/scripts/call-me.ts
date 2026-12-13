// Makes Twilio call your phone and connect you to the AI.
// Family members are only called if the number is the parent's in data/family.json.
//
// Usage: npm run call:paid -- +919876543210

import twilio from 'twilio';

const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, PUBLIC_URL } = process.env;
const to = process.argv[2];

if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_PHONE_NUMBER || !PUBLIC_URL) {
  console.error('Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER and PUBLIC_URL first.');
  process.exit(1);
}
if (!to?.startsWith('+')) {
  console.error('Give the phone number to call in +country format, e.g. npm run call:paid -- +919876543210');
  process.exit(1);
}

const base = PUBLIC_URL.replace(/\/$/, '');
const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);

const call = await client.calls.create({
  to,
  from: TWILIO_PHONE_NUMBER,
  url: `${base}/voice/talk`,
  timeLimit: 30 * 60,
});

console.log(`Calling ${to}... (call ${call.sid})`);
