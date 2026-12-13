import { Router } from 'express';
import type { Request, Response } from 'express';
import twilio from 'twilio';
import type { CareEngine, Incident } from '../care/engine.js';
import { config } from '../config.js';
import type { Family } from '../family/family.js';
import type { VoiceWebhookBody } from '../types/twilio.js';
import { conferenceName, queryText, sendTwiml } from './twiml.js';

const { VoiceResponse } = twilio.twiml;
type VoiceResponse = InstanceType<typeof VoiceResponse>;

const VOICE = { voice: 'Polly.Aditi', language: 'en-IN' } as const;

type FamilyRequest = Request<unknown, unknown, Partial<VoiceWebhookBody & { Digits: string }>>;

/** Calls with the family: press 1 to take charge, hear the briefing, join the parent. */
export function createFamilyRouter(family: Family, engine: CareEngine): Router {
  const router = Router();
  const parentName = family.parent.address;
  const link = (path: string, req: FamilyRequest): string => {
    const query = new URLSearchParams({ incident: queryText(req, 'incident'), contact: queryText(req, 'contact') });
    return `${config.publicUrl}/family/${path}?${query.toString()}`;
  };

  router.post('/answer', (req: FamilyRequest, res: Response) => {
    const incident = engine.incident(queryText(req, 'incident'));
    if (incident?.status !== 'ringing') {
      sendTwiml(res, alreadyHandled(incident));
      return;
    }

    const question =
      incident.kind === 'emergency'
        ? `This is Huddle. There is an emergency with ${parentName}. Press 1 to take charge.`
        : `This is Huddle. ${parentName} wants to talk to you. Press 1 to connect.`;
    const response = new VoiceResponse();
    // Pressing a key also proves this is a person and not voicemail.
    for (let i = 0; i < 2; i++) {
      response.gather({ numDigits: 1, timeout: 6, action: link('claim', req) }).say(VOICE, question);
    }
    response.say(VOICE, 'No key was pressed. Goodbye.');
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
      sendTwiml(res, alreadyHandled(incident));
      return;
    }

    if (incident.kind === 'emergency') response.say(VOICE, `${incident.summary} This was ${timeAgo(incident.startedAt)}.`);
    response.say(VOICE, 'Connecting you now.');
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

  function alreadyHandled(incident: Incident | undefined): VoiceResponse {
    const helper = incident?.claimedBy?.name;
    const response = new VoiceResponse();
    response.say(
      VOICE,
      helper ? `${helper} is already helping ${parentName}. Thank you.` : 'This alert is no longer active. Thank you.',
    );
    return response;
  }

  return router;
}

function timeAgo(date: Date): string {
  const minutes = Math.round((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  return minutes === 1 ? '1 minute ago' : `${String(minutes)} minutes ago`;
}
