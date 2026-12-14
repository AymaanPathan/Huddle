import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';
import type { AiProvider } from '../src/ai/providers/types.js';
import { defaultPlan } from '../src/care/plan.js';
import { PlanStore } from '../src/care/planStore.js';
import { parentStatus } from '../src/dashboard/overview.js';
import type { Overview } from '../src/dashboard/types.js';
import { FamilyStore } from '../src/family/familyStore.js';
import { createApiRouter } from '../src/routes/api.js';
import { family, settle, setup, situation } from './helpers.js';

const KEY = 'family-secret';
const planner: AiProvider = {
  name: 'fake',
  model: 'fake',
  complete: () => Promise.reject(new Error('rate limited')),
};
const t = setup();
const plans = new PlanStore(t.db, family);
const app = express();
app.use('/api', createApiRouter({ demo: false, huddleNumber: '+15005550006', family, familyStore: new FamilyStore(family, null), engine: t.engine, plans, huddles: t.huddles, timeline: t.log, planner, accessKey: KEY }));
const server = createServer(app);
let base = '';

before(async () => {
  server.listen(0);
  await once(server, 'listening');
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const headers = { cookie: `huddle_family=${KEY}`, 'content-type': 'application/json' };
const post = (path: string, body: unknown, init = headers): Promise<Response> =>
  fetch(base + path, { method: 'POST', headers: init, body: JSON.stringify(body) });
const overview = async (): Promise<Overview> => (await (await fetch(`${base}/overview`, { headers })).json()) as Overview;

test('nothing can be read or changed without the private link', async () => {
  const stranger = { cookie: 'huddle_family=wrong', 'content-type': 'application/json' };
  for (const path of ['/overview', '/live']) {
    assert.equal((await fetch(base + path, { headers: stranger })).status, 401);
  }
  assert.equal((await post('/plan', {}, stranger)).status, 401);
  assert.equal((await post('/plan/draft', {}, stranger)).status, 401);
  assert.equal((await post('/sign-in', { key: 'wrong' }, stranger)).status, 401);

  const signedIn = await post('/sign-in', { key: KEY }, stranger);
  assert.match(signedIn.headers.get('set-cookie') ?? '', /HttpOnly; SameSite=Strict/);
  assert.equal((await post('/demo', {})).status, 404, 'no demo on the real server');
});

test('full phone numbers never reach the page', async () => {
  const text = JSON.stringify(await overview());
  for (const person of [family.parent, ...family.contacts]) assert.ok(!text.includes(person.phone));
});

test('a plan is checked before saving, and never overwrites a newer one', async () => {
  const plan = defaultPlan(family);
  const save = (body: object): Promise<Response> => post('/plan', { author: 'rahul', request: 'x', plan, basedOn: 0, ...body });
  const broken = structuredClone(plan);
  broken.rules.forEach((rule) => (rule.do.ring = [{ contacts: ['suresh'], seconds: 30 }]));
  assert.equal((await save({ plan: broken })).status, 400);
  assert.equal((await save({ author: 'suresh' })).status, 400);
  assert.equal(plans.saved(), null);

  assert.equal((await save({})).status, 200);
  assert.equal((await save({})).status, 409);
  const { plan: shown } = await overview();
  assert.deepEqual([shown.author, shown.current], ['Rahul', plan]);
});

test('when the AI fails, the family gets a plain message', async () => {
  const res = await post('/plan/draft', { author: 'rahul', request: 'call everyone', current: null });
  assert.equal(res.status, 502);
  assert.match(await res.text(), /couldn't turn that into a workflow/);
});

test('the status follows an emergency live, and is never "fine" without hearing from him', async () => {
  assert.equal((await overview()).status.kind, 'on_call');
  t.engine.parentDisconnected('CAdad');
  assert.equal((await overview()).status.kind, 'never');

  const abort = new AbortController();
  const live = await fetch(`${base}/live`, { headers, signal: abort.signal });
  assert.ok(live.body);
  const reader = (live.body as ReadableStream<Uint8Array>).getReader();
  await reader.read();

  t.engine.report('CAdad', situation());
  await settle();
  const { value } = await reader.read();
  const sent = JSON.parse(new TextDecoder().decode(value).replace(/^data: /, '')) as Overview;
  abort.abort();
  assert.equal(sent.status.kind, 'emergency');
  assert.ok(sent.live && sent.live.ringing.length > 0);

  const id = t.incidentId();
  t.engine.claim(id, 'priya');
  t.engine.join(id);
  t.end('priya', 'completed');
  const { status } = await overview();
  assert.deepEqual([status.kind, status.contactId], ['handled', 'priya']);
});

test('silence for a day is "quiet", and an unanswered emergency needs attention', () => {
  const now = new Date('2027-01-12T12:00:00Z');
  const at = '2027-01-12T11:00:00Z';
  const emergency = { id: 2, at, type: 'emergency' as const, text: 'He fell.', incidentId: 'i1', data: {} };
  const unanswered = { id: 3, at, type: 'unanswered' as const, text: '', incidentId: 'i1', data: {} };
  const fine = { id: 4, at, type: 'situation' as const, text: '', incidentId: null, data: { category: 'casual_chat', summary: 'All good.' } };

  assert.equal(parentStatus([], null, false, '2027-01-11T11:00:00Z', now).kind, 'quiet');
  assert.equal(parentStatus([], null, false, at, now).kind, 'heard');
  assert.equal(parentStatus([fine], null, false, at, now).kind, 'fine');
  assert.equal(parentStatus([unanswered, emergency], null, false, at, now).kind, 'needs_attention');
  // The server restarted in the middle: nobody knows how it ended.
  assert.equal(parentStatus([emergency], null, false, at, now).kind, 'needs_attention');
  const wantsPriya = { ...fine, data: { category: 'wants_to_talk' } };
  assert.equal(parentStatus([wantsPriya, unanswered, emergency], null, false, at, now).kind, 'needs_attention');
  assert.equal(parentStatus([fine, unanswered, emergency], null, false, at, now).kind, 'fine');
});
