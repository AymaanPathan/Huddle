import { Router } from 'express';
import type { Request, Response } from 'express';
import twilio from 'twilio';
import type { CareEngine, Incident } from '../care/engine.js';
import { config } from '../config.js';
import { phrases, VOICE } from '../care/phrases.js';
import type { Language } from '../care/phrases.js';
import { findContact } from '../family/family.js';
import type { Family } from '../family/family.js';
import type { VoiceWebhookBody } from '../types/twilio.js';
import { conferenceName, queryText, sendTwiml } from './twiml.js';

const { VoiceResponse } = twilio.twiml;
type VoiceResponse = InstanceType<typeof VoiceResponse>;

type FamilyRequest = Request<unknown, unknown, Partial<VoiceWebhookBody & { Digits: string }>>;

/** Calls with the family: press 1 to take charge, hear the briefing, join the parent. */
export function createFamilyRouter(family: Family, engine: CareEngine): Router {
  const router = Router();
  // Read each time: the family can change these details on the web page.
  const parentName = (): string => family.parent.address;
  const languageOf = (req: FamilyRequest): Language => findContact(family, queryText(req, 'contact'))?.language ?? 'en';
  const link = (path: string, req: FamilyRequest): string => {
    const query = new URLSearchParams({ incident: queryText(req, 'incident'), contact: queryText(req, 'contact') });
    return `${config.publicUrl}/family/${path}?${query.toString()}`;
  };

  router.post('/answer', (req: FamilyRequest, res: Response) => {
    const incident = engine.incident(queryText(req, 'incident'));
    if (incident?.status !== 'ringing') {
      sendTwiml(res, alreadyHandled(incident, languageOf(req)));
      return;
    }

    const language = languageOf(req);
    const question = phrases.question(incident, parentName(), language);
    const response = new VoiceResponse();
    // Pressing a key also proves this is a person and not voicemail.
    for (let i = 0; i < 2; i++) {
      response.gather({ numDigits: 1, timeout: 6, action: link('claim', req) }).say(VOICE[language], question);
    }
    response.say(VOICE[language], phrases.noKey[language]);
    sendTwiml(res, response);
  });

  router.post('/claim', (req: FamilyRequest, res: Response) => {
    const incidentId = queryText(req, 'incident');
    const response = new VoiceResponse();
    if (req.body.Digits !== '1') {
      response.redirect(link('answer', req));
      sendTwiml(res, response);
      return;
    }
    const claimed = engine.claim(incidentId, queryText(req, 'contact'));
    const incident = engine.incident(incidentId);
    if (!claimed || !incident) {
      sendTwiml(res, alreadyHandled(incident, languageOf(req)));
      return;
    }

    response.say(VOICE[languageOf(req)], phrases.briefing(incident, languageOf(req)));
    response.redirect(link('join', req));
    sendTwiml(res, response);
  });

  router.post('/join', (req: FamilyRequest, res: Response) => {
    const incidentId = queryText(req, 'incident');
    engine.join(incidentId);
    const response = new VoiceResponse();
    response.dial().conference({ endConferenceOnExit: true, beep: 'false' }, conferenceName(incidentId));
    sendTwiml(res, response);
  });

  router.post('/status', (req: FamilyRequest, res: Response) => {
    res.sendStatus(204);
    const { CallSid = '', CallStatus = 'completed' } = req.body;
    engine.contactCallEnded(queryText(req, 'incident'), queryText(req, 'contact'), CallSid, CallStatus);
  });

  function alreadyHandled(incident: Incident | undefined, language: Language): VoiceResponse {
    const response = new VoiceResponse();
    response.say(VOICE[language], phrases.alreadyHandled(incident?.claimedBy?.name, parentName(), language));
    return response;
  }

  return router;
}
