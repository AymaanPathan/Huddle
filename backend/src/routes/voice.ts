import { Router } from 'express';
import type { Request, Response } from 'express';
import twilio from 'twilio';
import { welcomeGreeting } from '../ai/prompts.js';
import { config, relayUrl } from '../config.js';
import { demoProfile } from '../demo/profile.js';
import { verifyTwilioSignature } from '../middleware/twilioSignature.js';
import type { RelayEndedBody, VoiceWebhookBody } from '../types/twilio.js';

const { VoiceResponse } = twilio.twiml;

type VoiceRequest = Request<unknown, unknown, Partial<VoiceWebhookBody>>;
type RelayEndedRequest = Request<unknown, unknown, Partial<RelayEndedBody>>;

export const voiceRouter: Router = Router();
voiceRouter.use(verifyTwilioSignature);

// Every call (incoming, or outgoing via call-me) starts here.
voiceRouter.post('/incoming', (req: VoiceRequest, res: Response) => {
  const { From = 'unknown', CallSid = 'unknown' } = req.body;
  console.log(`[${CallSid}] call from ${From} (mode: ${config.voiceMode})`);

  const twiml = config.voiceMode === 'ai' ? aiConversation() : greetingOnly();
  res.type('text/xml').send(twiml);
});

// Twilio calls this when the ConversationRelay session ends.
voiceRouter.post('/relay-ended', (req: RelayEndedRequest, res: Response) => {
  const { CallSid = 'unknown', SessionStatus, SessionDuration, ErrorCode, ErrorMessage, HandoffData } = req.body;
  console.log(`[${CallSid}] relay session ${SessionStatus ?? '?'} after ${SessionDuration ?? '?'}s`);
  if (ErrorCode) console.error(`[${CallSid}] relay error ${ErrorCode}: ${ErrorMessage ?? ''}`);
  if (HandoffData) console.log(`[${CallSid}] handoff: ${HandoffData}`);

  const response = new VoiceResponse();
  if (SessionStatus === 'failed') {
    response.say(
      { voice: 'Polly.Aditi', language: 'hi-IN' },
      'Maaf kijiye, abhi connection mein dikkat hai. Kripya thodi der baad phir call kijiye.',
    );
  }
  res.type('text/xml').send(response.toString());
});

// Twilio reports call progress here (ringing, answered, completed...).
voiceRouter.post('/status', (req: VoiceRequest, res: Response) => {
  const { CallSid = 'unknown', CallStatus = 'unknown', To = 'unknown' } = req.body;
  console.log(`[${CallSid}] call to ${To}: ${CallStatus}`);
  res.sendStatus(204);
});

/** Day 1: a plain spoken greeting. Works on trial accounts. */
function greetingOnly(): string {
  const response = new VoiceResponse();
  response.say(
    { voice: 'Polly.Aditi', language: 'hi-IN' },
    'Namaste! Huddle mein aapka swagat hai. Hello from Huddle, your phone care assistant.',
  );
  return response.toString();
}

/** Day 2+: a live AI conversation over ConversationRelay. Paid accounts only. */
function aiConversation(): string {
  const { language, ttsVoice, speechModel } = config.voice;
  const response = new VoiceResponse();
  const connect = response.connect({ action: `${config.publicUrl}/voice/relay-ended` });

  const relay = connect.conversationRelay({
    url: relayUrl(),
    welcomeGreeting: welcomeGreeting(demoProfile),
    welcomeGreetingInterruptible: 'any',
    interruptible: 'any',
    language,
    ttsProvider: 'ElevenLabs',
    voice: ttsVoice,
    transcriptionProvider: 'Deepgram',
    speechModel,
    hints: [demoProfile.address, ...demoProfile.contacts.map((c) => c.name), 'Huddle'].join(','),
  });

  if (language === 'hi-IN') {
    // Lets the session switch to English when needed.
    relay.language({
      code: 'en-US',
      ttsProvider: 'ElevenLabs',
      voice: ttsVoice,
      transcriptionProvider: 'Deepgram',
      speechModel,
    });
  }

  return response.toString();
}
