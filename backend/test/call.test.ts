// A whole emergency over real HTTP and WebSocket, signed the way Twilio signs.
// Only the phone and the AI are fake.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';
import twilio from 'twilio';
import WebSocket from 'ws';
import type { AiProvider } from '../src/ai/providers/types.js';
import { CircleHub } from '../src/circles/hub.js';
import { AccountStore } from '../src/accounts/accounts.js';
import { openDatabase } from '../src/db.js';
import { SpaceHub } from '../src/spaces/hub.js';
import { Requests } from '../src/spaces/requests.js';
import { SpaceStore } from '../src/spaces/store.js';
import { family, FakePhone, settle, situation } from './helpers.js';

const PUBLIC_URL = 'https://huddle.test';
const TOKEN = 'test-token';
Object.assign(process.env, {
  PUBLIC_URL,
  TWILIO_ACCOUNT_SID: 'ACtest',
  TWILIO_AUTH_TOKEN: TOKEN,
  TWILIO_PHONE_NUMBER: '+15005550006',
});
// Loaded after the settings above, which config.ts reads on import.
const { createVoiceRouter } = await import('../src/routes/voice.js');
const { createFamilyRouter } = await import('../src/routes/family.js');
const { verifyTwilioSignature } = await import('../src/middleware/twilioSignature.js');
const { attachRelayServer } = await import('../src/relay/server.js');

/** Reports a fall, then replies. */
const provider: AiProvider = {
  name: 'fake',
  model: 'fake',
  complete: ({ messages, onText }) => {
    if (messages.at(-1)?.role === 'tool') {
      onText('Priya is being called.');
      return Promise.resolve({ refused: false, message: { role: 'assistant', text: 'Priya is being called.', toolCalls: [] } });
    }
    const toolCalls = [{ id: 'c1', name: 'report_situation', input: situation() }];
    return Promise.resolve({ refused: false, message: { role: 'assistant', text: '', toolCalls } });
  },
};

const phone = new FakePhone();
const db = openDatabase(':memory:');
const noPhone = { text: () => Promise.resolve(), call: () => Promise.resolve() };
const spaces = new SpaceHub({ store: new SpaceStore(db), phone: noPhone, publicUrl: PUBLIC_URL });
const hub = new CircleHub({ db, phoneFor: () => phone, now: () => new Date('2027-01-12T16:00:00Z') });
const circle = hub.create("Papa's circle", null, structuredClone(family));
const app = express();
app.use(express.urlencoded({ extended: false }));
app.use('/voice', verifyTwilioSignature, createVoiceRouter(hub, spaces));
app.use('/family', verifyTwilioSignature, createFamilyRouter(hub));
const server = createServer(app);
attachRelayServer(server, { provider, hub, accounts: new AccountStore(db), spaceCalls: { hub: spaces, requests: new Requests(spaces, provider), provider } });
const c = `circle=${circle.id}`;
let port = 0;

before(async () => {
  server.listen(0);
  await once(server, 'listening');
  port = (server.address() as AddressInfo).port;
});
after(() => {
  server.close();
});

async function post(path: string, params: Record<string, string> = {}): Promise<string> {
  const signature = twilio.getExpectedTwilioSignature(TOKEN, PUBLIC_URL + path, params);
  const res = await fetch(`http://localhost:${port}${path}`, {
    method: 'POST',
    headers: { 'X-Twilio-Signature': signature },
    body: new URLSearchParams(params),
  });
  assert.ok(res.ok, `${path} returned ${res.status}`);
  return res.text();
}

/** The URL Twilio would request next. */
function nextPath(twiml: string, pattern: RegExp): string {
  const url = pattern.exec(twiml)?.[1]?.replaceAll('&amp;', '&');
  assert.ok(url, `no next step in ${twiml}`);
  return url.replace(PUBLIC_URL, '');
}

async function connectToAi(): Promise<{ ws: WebSocket; received: Record<string, unknown>[] }> {
  const signature = twilio.getExpectedTwilioSignature(TOKEN, 'wss://huddle.test/relay', {});
  const ws = new WebSocket(`ws://localhost:${port}/relay`, { headers: { 'X-Twilio-Signature': signature } });
  const received: Record<string, unknown>[] = [];
  ws.on('message', (raw: Buffer) => received.push(JSON.parse(raw.toString('utf8')) as Record<string, unknown>));
  await once(ws, 'open');
  return { ws, received };
}

async function until(done: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!done()) {
    assert.ok(Date.now() < deadline, 'timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('requests that are not from Twilio are refused', async () => {
  const res = await fetch(`http://localhost:${port}/voice/incoming`, { method: 'POST' });
  assert.equal(res.status, 403);
  const ws = new WebSocket(`ws://localhost:${port}/relay`);
  const [error] = (await once(ws, 'error')) as [Error];
  assert.match(error.message, /403/);
});

test('a missed call is rejected and called back once; a stranger never reaches the AI', async () => {
  const from = { From: family.parent.phone };
  assert.match(await post('/voice/incoming', from), /<Reject reason="busy"/);
  await post('/voice/incoming', from);
  await until(() => phone.parentRuns.length > 0);
  await settle();
  assert.deepEqual(phone.parentRuns, [{ attempt: 1 }]);

  const stranger = await post('/voice/incoming', { From: '+15550009999' });
  assert.match(stranger, /I don't know this number yet/);
  assert.doesNotMatch(stranger, /<ConversationRelay/);
});

test('fall → family rings → press 1 → briefing → both in one conference → back to the AI', async () => {
  const twiml = await post(`/voice/talk?${c}`, { To: family.parent.phone });
  assert.match(twiml, /name="isParent" value="true"/);
  assert.match(twiml, /<Language code="en-US"/);

  const { ws, received } = await connectToAi();
  ws.send(
    JSON.stringify({ type: 'setup', callSid: 'CAdad', customParameters: { isParent: 'true', greeting: 'hi', language: 'hi-IN', circle: circle.id } }),
  );
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'मैं गिर गया', lang: 'hi-IN', last: true }));
  await until(() => received.some((m) => m.last === true));
  assert.equal(phone.rung.length, 3);

  const id = phone.rings.at(-1)?.incidentId ?? '';
  const query = (contact: string): string => `${c}&incident=${id}&contact=${contact}`;
  const answer = await post(`/family/answer?${query('priya')}`);
  assert.match(answer, /Press 1 to take charge/);
  const briefing = await post(nextPath(answer, /action="([^"]+)"/), { Digits: '1' });
  assert.match(briefing, /fell in the bathroom.*This was just now/);

  const tooLate = await post(`/family/claim?${query('rahul')}`, { Digits: '1' });
  assert.match(tooLate, /Priya is already helping/);

  const helper = await post(nextPath(briefing, /<Redirect>([^<]+)</));
  assert.match(helper, new RegExp(`>huddle-${id}</Conference>`));
  await until(() => received.some((m) => m.type === 'end'));
  const { handoffData } = received.find((m) => m.type === 'end') as { handoffData: string };
  ws.close();

  const parent = await post(`/voice/relay-ended?${c}`, { HandoffData: handoffData, CallStatus: 'in-progress' });
  assert.match(parent, /Priya फ़ोन पर हैं/);
  assert.match(parent, new RegExp(`>huddle-${id}</Conference>`));
  assert.deepEqual(phone.texted, ['rahul', 'mehta']);

  const back = await post(nextPath(parent, /<Dial action="([^"]+)"/), { CallStatus: 'in-progress' });
  assert.match(back, /<ConversationRelay/);
  assert.equal(circle.engine.incident(id)?.status, 'closed');
});
