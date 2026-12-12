// Makes Twilio call your phone and play the same greeting as an incoming call.
// Handy in India: you don't pay international rates to call a US number.
//
// Usage: npm run call:trial -- +919876543210
//        npm run call:paid  -- +919876543210
// On a trial account, the number must be a Verified Caller ID.

import twilio from 'twilio';

const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, PUBLIC_URL } = process.env;
const to = process.argv[2];

if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_PHONE_NUMBER || !PUBLIC_URL) {
  console.error('Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER and PUBLIC_URL first.');
  process.exit(1);
}
if (!to?.startsWith('+')) {
  console.error('Give the phone number to call in +country format, e.g. npm run call:trial -- +919876543210');
  process.exit(1);
}

const base = PUBLIC_URL.replace(/\/$/, '');
const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);

const call = await client.calls.create({
  to,
  from: TWILIO_PHONE_NUMBER,
  url: `${base}/voice/incoming`,
  method: 'POST',
  statusCallback: `${base}/voice/status`,
  statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
  statusCallbackMethod: 'POST',
});

console.log(`Calling ${to}... (call ${call.sid})`);
