import type { WebSocket } from 'ws';
import { CallAgent } from '../ai/agent.js';
import type { AiProvider } from '../ai/providers/types.js';
import { spokenLanguage } from '../ai/safetyNet.js';
import type { SpokenLanguage } from '../ai/tools.js';
import type { Circle, CircleHub } from '../circles/hub.js';
import { emptyFamily } from '../family/family.js';
import type { RelayInbound, RelayOutbound } from '../types/twilio.js';

export interface RelayDependencies {
  provider: AiProvider;
  hub: CircleHub;
}

const RELAY_LANGUAGE = { hi: 'hi-IN', en: 'en-US' } as const;

/** Said in turn when he goes quiet while the family's phones are ringing. */
const COMFORT = [
  { hi: 'मैं यहीं हूँ। फ़ोन लग रहा है, बस थोड़ा इंतज़ार कीजिए।', en: "I'm still here. The phone is ringing, just a little longer." },
  { hi: 'आराम से साँस लीजिए। मैं आपके साथ हूँ।', en: "Breathe slowly. I'm right here with you." },
];
const QUIET_MS = 12_000;
/** Rough time to speak one character, to guess when a reply has finished playing. */
const MS_PER_CHARACTER = 70;

const NOT_REGISTERED = {
  note: "This phone number isn't registered with a family, so nobody can be called. If this is a real emergency, tell them clearly to call 112 themselves.",
};

/**
 * Handles one ConversationRelay WebSocket: Twilio sends us what the caller
 * said (already transcribed) and we stream back text for it to speak.
 */
export function handleRelaySession(ws: WebSocket, { provider, hub }: RelayDependencies): void {
  let agent: CallAgent | null = null;
  /** The circle this call belongs to. Null for a number no circle looks after. */
  let circle: Circle | null = null;
  let callSid = 'unknown';
  let language: SpokenLanguage = 'hi';
  let leaving = false;
  let isRegistered = false;
  let replies: Promise<unknown> = Promise.resolve();
  let quietSince = Date.now();
  let comforted = 0;

  const send = (message: RelayOutbound): void => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
  };
  const log = (text: string): void => {
    console.log(`[${callSid.slice(-6)}] ${text}`);
  };
  /** Only the parent's own calls are kept, for the family to read. */
  const remember = (speaker: 'parent' | 'huddle', text: string): void => {
    if (isRegistered && text.trim()) circle?.timeline.said(callSid, speaker, text.trim());
  };
  const speak = (token: string): void => {
    quietSince = Math.max(quietSince, Date.now()) + token.length * MS_PER_CHARACTER;
    send({ type: 'text', token, last: false });
  };

  /** Says a fixed line once the AI has finished its current reply. */
  const say = (text: { hi: string; en: string }): void => {
    replies = replies.then(() => {
      if (leaving) return;
      const line = text[language];
      log(`Huddle: ${line}`);
      remember('huddle', line);
      speak(line);
      send({ type: 'text', token: '', last: true });
      agent?.addSpoken(line);
    });
  };

  const keepCompany = setInterval(() => {
    if (leaving || !circle?.engine.isRinging(callSid) || Date.now() - quietSince < QUIET_MS) return;
    const line = COMFORT[comforted++ % COMFORT.length];
    if (line) say(line);
  }, 2000);

  const onSetup = (message: Extract<RelayInbound, { type: 'setup' }>): void => {
    callSid = message.callSid;
    const { isParent, greeting = '', language: startLanguage, circle: circleId = '' } = message.customParameters ?? {};
    const current = hub.get(circleId) ?? null;
    circle = current;
    isRegistered = isParent === 'true' && current !== null;
    language = startLanguage === 'en-US' ? 'en' : 'hi';
    quietSince = Date.now() + greeting.length * MS_PER_CHARACTER;
    log(`connected to the AI${isRegistered ? '' : ' (unregistered caller: the family will not be called)'}`);

    remember('huddle', greeting);
    if (isRegistered && current) {
      current.engine.parentConnected(callSid, {
        say,
        moveToConference: (incidentId) => {
          leaving = true;
          agent?.interrupt();
          send({ type: 'end', handoffData: JSON.stringify({ incidentId, language }) });
        },
      });
    }

    agent = new CallAgent({
      callSid,
      family: current?.family ?? emptyFamily(),
      isParent: isRegistered,
      greeting,
      provider,
      onSituation: (situation) => {
        language = situation.language;
        if (isRegistered && current) return current.engine.report(callSid, situation);
        log(`unregistered caller reported ${situation.category}: ${situation.summary}`);
        return NOT_REGISTERED;
      },
      onSwitchLanguage: (next) => {
        language = next;
        log(`switching to ${RELAY_LANGUAGE[next]}`);
        send({ type: 'language', ttsLanguage: RELAY_LANGUAGE[next], transcriptionLanguage: RELAY_LANGUAGE[next] });
      },
    });
  };

  const onPrompt = (current: CallAgent, message: Extract<RelayInbound, { type: 'prompt' }>): void => {
    log(`caller (${message.lang}): ${message.voicePrompt}`);
    remember('parent', message.voicePrompt);
    const started = Date.now();
    quietSince = started;
    let reply = '';
    replies = current
      .respond(message.voicePrompt, (token) => {
        if (leaving) return;
        if (!reply) log(`first words after ${String(Date.now() - started)} ms`);
        reply += token;
        speak(token);
      })
      .then((finished) => {
        if (reply) {
          log(`AI${finished ? '' : ' (cut off)'}: ${reply}`);
          remember('huddle', finished ? reply : `${reply} …`);
          language = spokenLanguage(reply);
        }
        // An interrupted reply must not close the turn: the next reply owns it.
        if (finished && !leaving) send({ type: 'text', token: '', last: true });
      });
  };

  ws.on('message', (raw: Buffer) => {
    let message: RelayInbound;
    try {
      message = JSON.parse(raw.toString('utf8')) as RelayInbound;
    } catch {
      console.warn('Ignoring non-JSON ConversationRelay message');
      return;
    }

    switch (message.type) {
      case 'setup':
        onSetup(message);
        break;
      case 'prompt':
        if (agent && message.last && !leaving) onPrompt(agent, message);
        break;
      case 'interrupt':
        log(`interrupted after "${message.utteranceUntilInterrupt}"`);
        quietSince = Date.now();
        agent?.interrupt(message.utteranceUntilInterrupt);
        break;
      case 'dtmf':
        log(`pressed ${message.digit}`);
        break;
      case 'info':
        break;
      case 'error':
        console.error(`[${callSid.slice(-6)}] ConversationRelay error: ${message.description}`);
        break;
    }
  });

  ws.on('close', () => {
    clearInterval(keepCompany);
    agent?.interrupt();
    circle?.engine.parentDisconnected(callSid);
    if (isRegistered && !leaving) circle?.timeline.record('call', `The call with ${circle.family.parent.address} ended`);
    log('left the AI');
  });

  ws.on('error', (err) => {
    console.error(`[${callSid.slice(-6)}] WebSocket error`, err);
  });
}
