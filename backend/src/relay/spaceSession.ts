import type { WebSocket } from 'ws';
import { z } from 'zod';
import type { AiProvider } from '../ai/providers/types.js';
import { SpaceCallAgent } from '../spaces/callAgent.js';
import { toCaller } from '../spaces/callPrompt.js';
import type { Match, SpaceHub } from '../spaces/hub.js';
import type { Requests } from '../spaces/requests.js';
import type { RelayOutbound } from '../types/twilio.js';

export interface SpaceCallDependencies {
  hub: SpaceHub;
  requests: Requests;
  provider: AiProvider;
}

export interface SpaceCall {
  callers: Match[];
  /** What they hear when the call opens. */
  greeting: string;
  /** The task Huddle called about. Null when they called Huddle. */
  about: string | null;
}

/** Checked, because a practice call's messages come from a browser. */
const InboundSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('setup'), from: z.string(), customParameters: z.record(z.string(), z.string()).optional() }),
  z.object({ type: z.literal('prompt'), voicePrompt: z.string().transform((s) => s.slice(0, 2000)), last: z.boolean() }),
  z.object({ type: z.literal('interrupt'), utteranceUntilInterrupt: z.string().transform((s) => s.slice(0, 2000)) }),
  z.object({ type: z.literal('dtmf'), digit: z.string() }),
  z.object({ type: z.literal('error'), description: z.string() }),
]);
type Inbound = z.infer<typeof InboundSchema>;
export type CallSetup = Extract<Inbound, { type: 'setup' }>;

/** Rough time to speak one character, to guess when a reply has finished playing. */
const MS_PER_CHARACTER = 65;
const QUIET_MS = 12_000;
/** A short pause before news, so it doesn't sound like part of the last sentence. */
const NEWS_AFTER_MS = 900;
/** Each call costs money by the minute, and each reply is an AI request. */
const MAX_CALL_MS = 10 * 60_000;
const MAX_REPLIES = 80;

const STILL_THERE = 'Are you still there?';
const NO_NEED_TO_WAIT = "You don't have to wait on the line. I'll text you when someone answers. Is there anything else?";
const GOODBYE = "I'll let you go now. Call me any time. Bye!";
const TIME_IS_UP = "We've been talking for a while, so I have to go now. Call me again any time. Bye!";

/**
 * One call between Huddle and someone in a space. It speaks Twilio's ConversationRelay
 * messages, so a real call and a practice call in the browser are the same conversation.
 *
 * A practice call is known from the start. A real one is worked out from Twilio's first message.
 */
export function handleSpaceCall(
  ws: WebSocket,
  { hub, requests, provider }: SpaceCallDependencies,
  start: SpaceCall | ((setup: CallSetup) => SpaceCall | null),
): void {
  let agent: SpaceCallAgent | null = null;
  let leaveSpace: (() => void) | null = null;
  let ending: NodeJS.Timeout | null = null;
  /** When the last words have probably finished playing. */
  let quietSince = Date.now();
  let checkedIn = false;
  let replies = 0;
  const startedAt = Date.now();
  const news: string[] = [];

  const send = (message: RelayOutbound): void => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
  };
  const speak = (token: string): void => {
    quietSince = Math.max(quietSince, Date.now()) + token.length * MS_PER_CHARACTER;
    send({ type: 'text', token, last: false });
  };
  const remember = (from: 'huddle' | 'member', text: string): void => {
    const caller = agent?.caller;
    if (caller && text.trim()) hub.saidOnCall(caller.space, caller.member, from, text.trim());
  };
  /** A fixed line, outside the AI's own replies. */
  const sayLine = (text: string): void => {
    speak(text);
    send({ type: 'text', token: '', last: true });
    agent?.addSpoken(text);
    remember('huddle', text);
  };
  /** Ends the call once the last words have been heard. If they talk before that, it stays open. */
  const hangUp = (): void => {
    ending ??= setTimeout(
      () => {
        send({ type: 'end' });
        // Twilio and the browser close it themselves. This is for one that doesn't.
        setTimeout(() => {
          ws.close();
        }, 5000).unref();
      },
      Math.max(0, quietSince - Date.now()) + 800,
    );
  };
  const keepOpen = (): void => {
    if (ending) clearTimeout(ending);
    ending = null;
  };

  const onSpace = ({ space, member }: Match): void => {
    leaveSpace?.();
    leaveSpace = hub.startCall(space, member, (text) => {
      const spoken = toCaller(text, member);
      if (!agent?.takeNews(spoken)) news.push(spoken);
    });
  };

  const open = (call: SpaceCall): void => {
    agent = new SpaceCallAgent({ hub, requests, provider, ...call, say: speak, onHangUp: hangUp, onSpace });
    if (agent.caller) onSpace(agent.caller);
    remember('huddle', call.greeting);
  };

  const onPrompt = (current: SpaceCallAgent, text: string): void => {
    if (!text.trim()) return;
    keepOpen();
    checkedIn = false;
    quietSince = Date.now();
    remember('member', text);
    if (++replies > MAX_REPLIES) {
      current.interrupt();
      sayLine(TIME_IS_UP);
      hangUp();
      return;
    }
    void current.respond(text).then(({ said, finished }) => {
      if (said) remember('huddle', finished ? said : `${said} …`);
      // A reply that was cut off must not close the turn: the next one owns it.
      if (finished) send({ type: 'text', token: '', last: true });
    });
  };

  /** News, silence and the time limit, when neither side is talking. */
  const watch = setInterval(() => {
    if (!agent || agent.isBusy || ending || ws.readyState !== ws.OPEN) return;
    const quiet = Date.now() - quietSince;
    if (quiet < NEWS_AFTER_MS) return;
    if (news.length > 0) {
      checkedIn = false;
      sayLine(`Good to know: ${news.splice(0).join(' ')}`);
    } else if (Date.now() - startedAt > MAX_CALL_MS) {
      sayLine(TIME_IS_UP);
      hangUp();
    } else if (quiet > QUIET_MS && checkedIn) {
      sayLine(GOODBYE);
      hangUp();
    } else if (quiet > QUIET_MS) {
      checkedIn = true;
      const { caller } = agent;
      const isWaiting = caller && [...caller.space.tasks.values()].some((t) => t.status === 'asking' && t.requestedBy === caller.member.id);
      sayLine(isWaiting ? NO_NEED_TO_WAIT : STILL_THERE);
    }
  }, 300);

  ws.on('message', (raw: Buffer) => {
    let message: Inbound;
    try {
      message = InboundSchema.parse(JSON.parse(raw.toString('utf8')));
    } catch {
      return; // Also messages we have no use for, like Twilio's "info".
    }
    switch (message.type) {
      case 'setup': {
        if (agent || typeof start !== 'function') break;
        const call = start(message);
        if (!call) {
          send({ type: 'end' });
          break;
        }
        quietSince = Date.now() + call.greeting.length * MS_PER_CHARACTER;
        open(call);
        break;
      }
      case 'prompt':
        if (agent && message.last) onPrompt(agent, message.voicePrompt);
        break;
      case 'dtmf':
        // The same keys as when Huddle asks with its simple voice.
        if (agent && message.digit === '1') onPrompt(agent, 'Yes.');
        if (agent && message.digit === '2') onPrompt(agent, 'No.');
        break;
      case 'interrupt':
        quietSince = Date.now();
        keepOpen();
        agent?.interrupt(message.utteranceUntilInterrupt);
        break;
      case 'error':
        console.error(`ConversationRelay error in a space call: ${message.description}`);
        break;
    }
  });

  ws.on('close', () => {
    clearInterval(watch);
    keepOpen();
    const caller = agent?.caller;
    agent?.interrupt();
    leaveSpace?.();
    // They hung up before hearing this, so it comes by text.
    if (caller && hub.get(caller.space.info.id)) for (const text of news) hub.text(caller.space, caller.member, text);
  });
  ws.on('error', (err) => {
    console.error('WebSocket error in a space call:', err.message);
  });

  if (typeof start !== 'function') {
    open(start);
    speak(start.greeting);
    send({ type: 'text', token: '', last: true });
  }
}
