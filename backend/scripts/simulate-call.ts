// Pretends to be Twilio ConversationRelay: connects to your local /relay
// WebSocket and sends what you type as if the caller said it. Tests the whole
// server path (WebSocket, streaming, interruptions) without a phone call.
// It joins as an unregistered caller, so the family is never called.
//
// Usage: 1. npm run dev:paid with VALIDATE_TWILIO_SIGNATURE=false
//        2. npm run simulate
// Commands: /interrupt  cut the AI off mid-reply
//           /quit       hang up

import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import WebSocket from 'ws';

const port = process.env.PORT ?? '3000';
const ws = new WebSocket(`ws://localhost:${port}/relay`);
let heard = '';

ws.on('open', () => {
  ws.send(
    JSON.stringify({
      type: 'setup',
      sessionId: 'VXsimulated',
      callSid: 'CAsimulated',
      from: '+919999999999',
      to: '+15550000000',
      direction: 'inbound',
      customParameters: { isParent: 'false', greeting: '', language: 'hi-IN' },
    }),
  );
  console.log('Connected as a simulated call. Type what Dad says.\n');
  void chat();
});

ws.on('message', (raw: Buffer) => {
  const message = JSON.parse(raw.toString('utf8')) as { type: string; token?: string; last?: boolean };
  if (message.type !== 'text') return;
  if (message.token) {
    heard += message.token;
    output.write(message.token);
  }
  if (message.last) output.write('\n[end of reply]\n');
});

ws.on('close', (code) => {
  console.log(`\nConnection closed (${String(code)}). Is the server running with VALIDATE_TWILIO_SIGNATURE=false?`);
  process.exit(0);
});

async function chat(): Promise<void> {
  const rl = createInterface({ input, output });
  for (;;) {
    const line = (await rl.question('')).trim();
    if (line === '/quit') {
      ws.close();
      return;
    }
    if (line === '/interrupt') {
      ws.send(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: heard, durationUntilInterruptMs: 500 }));
      console.log('[interrupted]');
      continue;
    }
    if (!line) continue;
    heard = '';
    output.write('AI: ');
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: line, lang: 'hi-IN', last: true }));
  }
}
