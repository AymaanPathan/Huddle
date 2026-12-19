import { Router } from 'express';
import type { Request, Response } from 'express';
import twilio from 'twilio';
import { config } from '../config.js';
import { SpaceError, pendingTry } from '../spaces/hub.js';
import type { SpaceHub } from '../spaces/hub.js';
import type { Requests } from '../spaces/requests.js';
import type { Space } from '../spaces/store.js';
import type { Member, Task } from '../spaces/types.js';
import { queryText, sendTwiml } from './twiml.js';

const { MessagingResponse, VoiceResponse } = twilio.twiml;
const VOICE = { voice: 'Polly.Joanna', language: 'en-US' } as const;
const YES = /\b(yes|yeah|yep|sure|ok|okay|of course|i can)\b/i;
const NO = /\b(no|nope|not|can't|cannot|sorry)\b/i;

type PhoneRequest = Request<unknown, unknown, Partial<Record<'From' | 'Body' | 'Digits' | 'SpeechResult', string>>>;

/** Texts from people in live spaces, and the calls that ask them to do something. */
export function createSpacePhoneRouter(hub: SpaceHub, requests: Requests): Router {
  const router = Router();

  router.post('/sms', (req: PhoneRequest, res: Response) => {
    const result = hub.incoming(req.body.From ?? '', req.body.Body ?? '');
    const response = new MessagingResponse();
    if ('request' in result) {
      const { space, member, request } = result;
      response.message('Got it. Huddle is working on it.');
      // Planning takes longer than Twilio waits, so the outcome is a text of its own.
      void requests.fromText(space, member, request);
    } else if (result.reply) {
      response.message(result.reply);
    }
    sendTwiml(res, response);
  });

  const find = (req: PhoneRequest): { space: Space; task: Task; member: Member } | null => {
    const space = hub.get(queryText(req, 'space'));
    const task = space?.tasks.get(queryText(req, 'task'));
    const member = space?.members.get(queryText(req, 'member'));
    return space && task && member ? { space, task, member } : null;
  };
  const link = (path: string, req: PhoneRequest): string => {
    const query = new URLSearchParams({ space: queryText(req, 'space'), task: queryText(req, 'task'), member: queryText(req, 'member') });
    return `${config.publicUrl}/spaces/${path}?${query.toString()}`;
  };
  const say = (res: Response, text: string): void => {
    const response = new VoiceResponse();
    response.say(VOICE, text);
    sendTwiml(res, response);
  };

  router.post('/ask', (req: PhoneRequest, res: Response) => {
    const found = find(req);
    if (!found || pendingTry(found.task)?.member !== found.member.id) {
      say(res, 'Hi, this is Huddle. This is already taken care of. Thank you, goodbye.');
      return;
    }
    const response = new VoiceResponse();
    const question = hub.spokenQuestion(found.space, found.task, found.member);
    for (let i = 0; i < 2; i++) {
      response
        .gather({ input: ['speech', 'dtmf'], numDigits: 1, timeout: 5, speechTimeout: 'auto', language: 'en-US', hints: 'yes, no', action: link('ask-answer', req) })
        .say(VOICE, `${question} Say yes, or press 1. Say no, or press 2.`);
    }
    // Nothing chosen: the status call below sends the question by text instead.
    response.say(VOICE, "I'll send you a text instead. Goodbye.");
    sendTwiml(res, response);
  });

  router.post('/ask-answer', (req: PhoneRequest, res: Response) => {
    const found = find(req);
    const { Digits = '', SpeechResult = '' } = req.body;
    // "No" first: "no, I can't, sorry, ok?" is a no.
    const choice = Digits === '1' ? 'yes' : Digits === '2' ? 'no' : NO.test(SpeechResult) ? 'no' : YES.test(SpeechResult) ? 'yes' : null;
    if (!found || choice === null) {
      const response = new VoiceResponse();
      response.say(VOICE, "Sorry, I didn't get that. I'll send you a text instead. Goodbye.");
      sendTwiml(res, response);
      return;
    }
    try {
      hub.answer(found.space, found.task, found.member, choice);
      say(res, choice === 'yes' ? 'Great, thank you! Text DONE to this number when it is finished. Goodbye.' : 'No problem. Thanks for telling me. Goodbye.');
    } catch (err) {
      if (!(err instanceof SpaceError)) throw err;
      say(res, err.message);
    }
  });

  router.post('/ask-status', (req: PhoneRequest, res: Response) => {
    res.sendStatus(204);
    const found = find(req);
    if (found) hub.callMissed(found.space, found.task, found.member.id);
  });

  return router;
}
