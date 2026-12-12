import type { WebSocket } from 'ws';
import { CallAgent } from '../ai/agent.js';
import { config } from '../config.js';
import { demoProfile } from '../demo/profile.js';
import { events } from '../events.js';
import type { RelayInbound, RelayOutbound } from '../types/twilio.js';

/**
 * Handles one ConversationRelay WebSocket: Twilio sends us what the caller
 * said (already transcribed) and we stream back text for it to speak.
 */
export function handleRelaySession(ws: WebSocket): void {
  let agent: CallAgent | null = null;
  let callSid = 'unknown';

  const send = (message: RelayOutbound): void => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
  };

  const log = (...parts: unknown[]): void => {
    console.log(`[${callSid}]`, ...parts);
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
      case 'setup': {
        callSid = message.callSid;
        log(`relay connected (${message.direction}, from ${message.from})`);
        agent = new CallAgent({
          callSid,
          profile: demoProfile,
          model: config.ai.model,
          effort: config.ai.effort,
          onSituation: (situation) => {
            events.emit('situation', { callSid, situation, at: new Date() });
          },
        });
        break;
      }

      case 'prompt': {
        if (!agent || !message.last) break;
        const current = agent;
        log(`caller (${message.lang}): ${message.voicePrompt}`);
        const started = Date.now();
        let firstToken = true;
        void current
          .respond(message.voicePrompt, (token) => {
            if (firstToken) {
              log(`first words after ${String(Date.now() - started)} ms`);
              firstToken = false;
            }
            send({ type: 'text', token, last: false });
          })
          .then((finished) => {
            // An interrupted reply must not close the turn: the next reply owns it.
            if (finished) send({ type: 'text', token: '', last: true });
          });
        break;
      }

      case 'interrupt':
        log(`interrupted after "${message.utteranceUntilInterrupt}"`);
        agent?.interrupt(message.utteranceUntilInterrupt);
        break;

      case 'dtmf':
        log(`pressed ${message.digit}`);
        break;

      case 'info':
        break;

      case 'error':
        console.error(`[${callSid}] ConversationRelay error: ${message.description}`);
        break;
    }
  });

  ws.on('close', () => {
    agent?.interrupt();
    log('relay closed');
  });

  ws.on('error', (err) => {
    console.error(`[${callSid}] WebSocket error`, err);
  });
}
