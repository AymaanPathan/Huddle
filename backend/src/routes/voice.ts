import { Router } from 'express';
import type { Request, Response } from 'express';
import twilio from 'twilio';
import { z } from 'zod';
import { BACK_WITH_AI_GREETING, welcomeGreeting } from '../ai/prompts.js';
import type { CareEngine } from '../care/engine.js';
import { config, relayUrl } from '../config.js';
import type { CallLanguage } from '../config.js';
import type { Family } from '../family/family.js';
import type { TwilioPhone } from '../phone/twilioPhone.js';
import type { Timeline } from '../timeline.js';
import type { RelayEndedBody, VoiceWebhookBody } from '../types/twilio.js';
import { conferenceName, queryText, sendTwiml } from './twiml.js';

const { VoiceResponse } = twilio.twiml;
type VoiceResponse = InstanceType<typeof VoiceResponse>;

type VoiceRequest = Request<unknown, unknown, Partial<VoiceWebhookBody>>;
type RelayEndedRequest = Request<unknown, unknown, Partial<RelayEndedBody>>;

const HandoffSchema = z.object({ incidentId: z.string(), language: z.enum(['hi', 'en']) });

const CALL_BACK_AFTER_MS = 3000;
const CALL_BACK_TRIES = 2;
/** Longer than one try takes. If Twilio's status never arrives, missed calls work again after this. */
const CALL_BACK_EXPIRES_MS = 60_000;

interface Dependencies {
  family: Family;
  engine: CareEngine;
  phone: Pick<TwilioPhone, 'callParent'>;
  timeline: Timeline;
}

/** Calls with the parent. */
export function createVoiceRouter({ family, engine, phone, timeline }: Dependencies): Router {
  const router = Router();
  // Read each time: the family can change these details on the web page.
  const parentName = (): string => family.parent.address;
  let callingBackUntil = 0;

  const callBack = (attempt: number): void => {
    callingBackUntil = Date.now() + CALL_BACK_EXPIRES_MS;
    setTimeout(() => {
      timeline.record('call', `Calling ${parentName()} back (try ${String(attempt)} of ${String(CALL_BACK_TRIES)})`);
      phone.callParent(attempt).catch((err: unknown) => {
        timeline.record('problem', `Couldn't call ${parentName()}: ${err instanceof Error ? err.message : String(err)}`);
        callBackFailed(attempt);
      });
    }, CALL_BACK_AFTER_MS);
  };

  const callBackFailed = (attempt: number): void => {
    if (attempt < CALL_BACK_TRIES) {
      callBack(attempt + 1);
      return;
    }
    callingBackUntil = 0;
    engine.parentUnreachable(`${parentName()} gave Huddle a missed call, but didn't answer when it called back twice.`);
  };

  // Someone called the Huddle number.
  router.post('/incoming', (req: VoiceRequest, res: Response) => {
    if (!family.parent.phone || req.body.From !== family.parent.phone) {
      timeline.record('call', 'Incoming call from an unregistered number');
      sendTwiml(res, talkToAi(false));
      return;
    }

    // The parent: hang up without answering so the call is free, then call back.
    const response = new VoiceResponse();
    response.reject({ reason: 'busy' });
    sendTwiml(res, response);
    if (Date.now() < callingBackUntil || engine.parentIsOnCall()) return;
    timeline.record('call', `Missed call from ${parentName()}`);
    callBack(1);
  });

  // Someone answered a call from Huddle that should go to the AI.
  router.post('/talk', (req: VoiceRequest, res: Response) => {
    const isParent = family.parent.phone !== '' && req.body.To === family.parent.phone;
    if (isParent) timeline.record('call', `${parentName()} answered and is talking to the AI`);
    sendTwiml(res, talkToAi(isParent));
  });

  router.post('/callback-status', (req: VoiceRequest, res: Response) => {
    res.sendStatus(204);
    if (req.body.CallStatus === 'completed') callingBackUntil = 0;
    else callBackFailed(Number(queryText(req, 'attempt')));
  });

  // The AI conversation ended: the parent is being joined to a family member, or hung up.
  router.post('/relay-ended', (req: RelayEndedRequest, res: Response) => {
    const { SessionStatus, ErrorCode, ErrorMessage, HandoffData, CallStatus } = req.body;
    if (ErrorCode) timeline.record('problem', `AI call error ${ErrorCode}: ${ErrorMessage ?? ''}`);

    const handoff = parseHandoff(HandoffData);
    if (handoff) {
      sendTwiml(res, joinFamily(handoff.incidentId, handoff.language));
      return;
    }

    const response = new VoiceResponse();
    if (SessionStatus === 'failed' && CallStatus === 'in-progress') {
      response.say(
        { voice: 'Polly.Aditi', language: 'hi-IN' },
        'माफ़ कीजिए, अभी connection में दिक्कत है। अगर emergency है तो 112 पर call कीजिए, या थोड़ी देर बाद फिर call कीजिए।',
      );
    }
    sendTwiml(res, response);
  });

  // The parent wasn't on the line, so Huddle called him, and he answered.
  router.post('/join', (req: VoiceRequest, res: Response) => {
    const incidentId = queryText(req, 'incident');
    timeline.record('connected', `${parentName()} answered the call`, incidentId);
    sendTwiml(res, joinFamily(incidentId, 'hi'));
  });

  router.post('/join-status', (req: VoiceRequest, res: Response) => {
    res.sendStatus(204);
    if (req.body.CallStatus !== 'completed') engine.parentDidNotJoin(queryText(req, 'incident'));
  });

  // The family member left. If the parent is still there, the AI takes over again.
  router.post('/after-conference', (req: VoiceRequest, res: Response) => {
    engine.close(queryText(req, 'incident'));
    const stillThere = req.body.CallStatus === 'in-progress';
    sendTwiml(res, stillThere ? talkToAi(true, BACK_WITH_AI_GREETING) : new VoiceResponse());
  });

  function joinFamily(incidentId: string, language: 'hi' | 'en'): VoiceResponse {
    const incident = engine.incident(incidentId);
    // The helper hung up in the last second: go back to the AI, not to an empty call.
    if (incident?.status !== 'connected') return talkToAi(true, BACK_WITH_AI_GREETING);

    const helper = incident.claimedBy?.name ?? 'Family';
    const response = new VoiceResponse();
    response.say(
      { voice: 'Polly.Aditi', language: language === 'hi' ? 'hi-IN' : 'en-IN' },
      language === 'hi' ? `${helper} फ़ोन पर हैं। मैं आपको जोड़ रही हूँ।` : `${helper} is on the line. Connecting you now.`,
    );
    const query = new URLSearchParams({ incident: incidentId }).toString();
    response
      .dial({ action: `${config.publicUrl}/voice/after-conference?${query}` })
      .conference({ endConferenceOnExit: true, beep: 'false' }, conferenceName(incidentId));
    return response;
  }

  /** The parent's own language, unless both are being recognised at once. */
  function startLanguage(isParent: boolean): CallLanguage {
    if (!isParent || config.voice.language === 'multi') return config.voice.language;
    return family.parent.language === 'hi' ? 'hi-IN' : 'en-US';
  }

  function talkToAi(isParent: boolean, fixedGreeting?: string): VoiceResponse {
    const { ttsVoice, speechModel } = config.voice;
    const language = startLanguage(isParent);
    const greeting = fixedGreeting ?? welcomeGreeting(family, language);
    const speech = { ttsProvider: 'ElevenLabs', voice: ttsVoice, transcriptionProvider: 'Deepgram', speechModel };

    const response = new VoiceResponse();
    const relay = response.connect({ action: `${config.publicUrl}/voice/relay-ended` }).conversationRelay({
      url: relayUrl(),
      welcomeGreeting: greeting,
      welcomeGreetingInterruptible: 'any',
      interruptible: 'any',
      language,
      ...speech,
      hints: [parentName(), ...family.contacts.map((c) => c.name), 'Huddle'].join(','),
    });
    // Both languages are set up so the AI can switch mid-call.
    if (language !== 'multi') relay.language({ code: language === 'hi-IN' ? 'en-US' : 'hi-IN', ...speech });
    relay.parameter({ name: 'isParent', value: String(isParent) });
    relay.parameter({ name: 'greeting', value: greeting });
    relay.parameter({ name: 'language', value: language });
    return response;
  }

  return router;
}

function parseHandoff(json: string | undefined): z.infer<typeof HandoffSchema> | null {
  if (!json) return null;
  try {
    return HandoffSchema.safeParse(JSON.parse(json)).data ?? null;
  } catch {
    return null;
  }
}
