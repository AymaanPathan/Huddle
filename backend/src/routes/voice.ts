import { Router } from 'express';
import type { Request, Response } from 'express';
import twilio from 'twilio';
import { z } from 'zod';
import { BACK_WITH_AI_GREETING, welcomeGreeting } from '../ai/prompts.js';
import type { Circle, CircleHub } from '../circles/hub.js';
import { checkHourlyLimit } from '../phone/limits.js';
import { callGreeting } from '../spaces/callPrompt.js';
import type { SpaceHub } from '../spaces/hub.js';
import { config, relayUrl } from '../config.js';
import type { CallLanguage } from '../config.js';
import { emptyFamily } from '../family/family.js';
import type { RelayEndedBody, VoiceWebhookBody } from '../types/twilio.js';
import { PLAIN_VOICE, talkToHuddle } from './spaceCall.js';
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

/**
 * Calls to the Huddle number, from a circle's parent or from someone in a space, and every call with the parent.
 * Each call says which circle it belongs to, except the parent's own missed call.
 */
export function createVoiceRouter(hub: CircleHub, spaces: SpaceHub): Router {
  const router = Router();
  /** Per circle: while Huddle is calling back, more missed calls are ignored. */
  const callingBackUntil = new Map<string, number>();
  const circleOf = (req: VoiceRequest): Circle | undefined => hub.get(queryText(req, 'circle'));
  const name = (circle: Circle): string => circle.family.parent.address;

  const callBack = (circle: Circle, attempt: number): void => {
    callingBackUntil.set(circle.id, Date.now() + CALL_BACK_EXPIRES_MS);
    setTimeout(() => {
      circle.timeline.record('call', `Calling ${name(circle)} back (try ${String(attempt)} of ${String(CALL_BACK_TRIES)})`);
      circle.phone.callParent({ attempt }).catch((err: unknown) => {
        circle.timeline.record('problem', `Couldn't call ${name(circle)}: ${err instanceof Error ? err.message : String(err)}`);
        callBackFailed(circle, attempt);
      });
    }, CALL_BACK_AFTER_MS);
  };

  const callBackFailed = (circle: Circle, attempt: number): void => {
    if (attempt < CALL_BACK_TRIES) {
      callBack(circle, attempt + 1);
      return;
    }
    callingBackUntil.delete(circle.id);
    circle.engine.parentUnreachable(`${name(circle)} gave Huddle a missed call, but didn't answer when it called back twice.`);
  };

  // Someone called the Huddle number.
  router.post('/incoming', (req: VoiceRequest, res: Response) => {
    const circle = hub.byParentPhone(req.body.From ?? '');
    if (!circle) {
      sendTwiml(res, answerSpaceCall(req.body));
      return;
    }

    // The parent: hang up without answering so the call is free, then call back.
    const response = new VoiceResponse();
    response.reject({ reason: 'busy' });
    sendTwiml(res, response);
    if (Date.now() < (callingBackUntil.get(circle.id) ?? 0) || circle.engine.parentIsOnCall()) return;
    circle.timeline.record('call', `Missed call from ${name(circle)}`);
    callBack(circle, 1);
  });

  // Someone answered a call from Huddle that should go to the AI.
  router.post('/talk', (req: VoiceRequest, res: Response) => {
    const circle = circleOf(req);
    const isParent = circle !== undefined && circle.family.parent.phone !== '' && req.body.To === circle.family.parent.phone;
    if (!circle || !isParent) {
      sendTwiml(res, talkToAi(circle ?? null, false));
      return;
    }
    const run = queryText(req, 'run');
    circle.timeline.record('call', `${name(circle)} answered and is talking to the AI`, run || null);
    const language = circle.family.parent.language;
    sendTwiml(res, talkToAi(circle, true, run ? (circle.scheduler.greeting(run, language) ?? undefined) : undefined));
  });

  router.post('/callback-status', (req: VoiceRequest, res: Response) => {
    res.sendStatus(204);
    const circle = circleOf(req);
    if (!circle) return;
    const status = req.body.CallStatus ?? 'failed';
    const run = queryText(req, 'run');
    if (run) circle.scheduler.ended(run, status);
    else if (status === 'completed') callingBackUntil.delete(circle.id);
    else callBackFailed(circle, Number(queryText(req, 'attempt')));
  });

  // The AI conversation ended: the parent is being joined to a family member, or hung up.
  router.post('/relay-ended', (req: RelayEndedRequest, res: Response) => {
    const circle = circleOf(req);
    const { SessionStatus, ErrorCode, ErrorMessage, HandoffData, CallStatus } = req.body;
    if (ErrorCode) circle?.timeline.record('problem', `AI call error ${ErrorCode}: ${ErrorMessage ?? ''}`);

    const handoff = parseHandoff(HandoffData);
    if (circle && handoff) {
      sendTwiml(res, joinFamily(circle, handoff.incidentId, handoff.language));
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
    const circle = circleOf(req);
    const incidentId = queryText(req, 'incident');
    if (!circle) {
      sendTwiml(res, new VoiceResponse());
      return;
    }
    circle.timeline.record('connected', `${name(circle)} answered the call`, incidentId);
    sendTwiml(res, joinFamily(circle, incidentId, 'hi'));
  });

  router.post('/join-status', (req: VoiceRequest, res: Response) => {
    res.sendStatus(204);
    if (req.body.CallStatus !== 'completed') circleOf(req)?.engine.parentDidNotJoin(queryText(req, 'incident'));
  });

  // The family member left. If the parent is still there, the AI takes over again.
  router.post('/after-conference', (req: VoiceRequest, res: Response) => {
    const circle = circleOf(req);
    circle?.engine.close(queryText(req, 'incident'));
    const stillThere = circle !== undefined && req.body.CallStatus === 'in-progress';
    sendTwiml(res, stillThere ? talkToAi(circle, true, BACK_WITH_AI_GREETING) : new VoiceResponse());
  });

  /** Someone in a space needs something. A number nobody added never reaches the AI. */
  function answerSpaceCall({ From = '', StirVerstat = '' }: Partial<VoiceWebhookBody>): VoiceResponse {
    const say = (text: string): VoiceResponse => {
      const response = new VoiceResponse();
      response.say(PLAIN_VOICE, text);
      return response;
    };
    const callers = spaces.callers(From);
    // The network says this number is faked, so this may not be the person it belongs to.
    if (StirVerstat.startsWith('TN-Validation-Failed')) return say("Hi, this is Huddle. I can't confirm your number, so please text me instead. Goodbye.");
    if (callers.length === 0) {
      return say("Hi, this is Huddle. I don't know this number yet. Ask someone in your space to add you, then call again. Goodbye.");
    }
    try {
      checkHourlyLimit('calls', config.maxCallsPerHour, 'MAX_CALLS_PER_HOUR');
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      return say('Hi, this is Huddle. A lot of people are calling right now. Please send me a text instead. Goodbye.');
    }
    return talkToHuddle({ callers, greeting: callGreeting(spaces, callers), ended: 'call-ended' });
  }

  function joinFamily(circle: Circle, incidentId: string, language: 'hi' | 'en'): VoiceResponse {
    const incident = circle.engine.incident(incidentId);
    // The helper hung up in the last second: go back to the AI, not to an empty call.
    if (incident?.status !== 'connected') return talkToAi(circle, true, BACK_WITH_AI_GREETING);

    const helper = incident.claimedBy?.name ?? 'Family';
    const response = new VoiceResponse();
    response.say(
      { voice: 'Polly.Aditi', language: language === 'hi' ? 'hi-IN' : 'en-IN' },
      language === 'hi' ? `${helper} फ़ोन पर हैं। मैं आपको जोड़ रही हूँ।` : `${helper} is on the line. Connecting you now.`,
    );
    const query = new URLSearchParams({ circle: circle.id, incident: incidentId }).toString();
    response
      .dial({ action: `${config.publicUrl}/voice/after-conference?${query}` })
      .conference({ endConferenceOnExit: true, beep: 'false' }, conferenceName(incidentId));
    return response;
  }

  /** The parent's own language, unless both are being recognised at once. */
  function startLanguage(circle: Circle | null, isParent: boolean): CallLanguage {
    if (!circle || !isParent || config.voice.language === 'multi') return config.voice.language;
    return circle.family.parent.language === 'hi' ? 'hi-IN' : 'en-US';
  }

  function talkToAi(circle: Circle | null, isParent: boolean, fixedGreeting?: string): VoiceResponse {
    const { ttsVoice, speechModel } = config.voice;
    const family = circle?.family ?? emptyFamily();
    const language = startLanguage(circle, isParent);
    const greeting = fixedGreeting ?? welcomeGreeting(family, language);
    const speech = { ttsProvider: 'ElevenLabs', voice: ttsVoice, transcriptionProvider: 'Deepgram', speechModel };

    const response = new VoiceResponse();
    const ended = `${config.publicUrl}/voice/relay-ended${circle ? `?${new URLSearchParams({ circle: circle.id }).toString()}` : ''}`;
    const relay = response.connect({ action: ended }).conversationRelay({
      url: relayUrl(),
      welcomeGreeting: greeting,
      welcomeGreetingInterruptible: 'any',
      interruptible: 'any',
      language,
      ...speech,
      hints: [family.parent.address, ...family.contacts.map((c) => c.name), 'Huddle'].filter(Boolean).join(','),
    });
    // Both languages are set up so the AI can switch mid-call.
    if (language !== 'multi') relay.language({ code: language === 'hi-IN' ? 'en-US' : 'hi-IN', ...speech });
    relay.parameter({ name: 'isParent', value: String(isParent) });
    relay.parameter({ name: 'circle', value: circle?.id ?? '' });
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
