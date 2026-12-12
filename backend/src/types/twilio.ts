// Fields Twilio sends (form-encoded) with voice webhooks that we use.
// Full list: https://www.twilio.com/docs/voice/twiml#request-parameters
export interface VoiceWebhookBody {
  CallSid: string;
  AccountSid: string;
  From: string;
  To: string;
  CallStatus: string;
  Direction: string;
}
