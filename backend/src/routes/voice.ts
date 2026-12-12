import { Router } from 'express';
import type { Request, Response } from 'express';
import twilio from 'twilio';
import { verifyTwilioSignature } from '../middleware/twilioSignature.js';
import type { VoiceWebhookBody } from '../types/twilio.js';

const { VoiceResponse } = twilio.twiml;

type VoiceRequest = Request<unknown, unknown, Partial<VoiceWebhookBody>>;

export const voiceRouter: Router = Router();
voiceRouter.use(verifyTwilioSignature);

// Day 1: any call to our Twilio number hears a greeting.
// Later this becomes the missed-call handler and ConversationRelay hand-off.
voiceRouter.post('/incoming', (req: VoiceRequest, res: Response) => {
  const { From = 'unknown', CallSid = 'unknown' } = req.body;
  console.log(`Incoming call ${CallSid} from ${From}`);

  const response = new VoiceResponse();
  response.say(
    { voice: 'Polly.Aditi', language: 'hi-IN' },
    'Namaste! Huddle mein aapka swagat hai. Hello from Huddle, your phone care assistant.',
  );

  res.type('text/xml').send(response.toString());
});

// Twilio reports call progress here (ringing, answered, completed...).
voiceRouter.post('/status', (req: VoiceRequest, res: Response) => {
  const { CallSid = 'unknown', CallStatus = 'unknown', To = 'unknown' } = req.body;
  console.log(`Call ${CallSid} to ${To}: ${CallStatus}`);
  res.sendStatus(204);
});
