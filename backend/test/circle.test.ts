import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import express from 'express';
import { systemPrompt } from '../src/ai/prompts.js';
import { defaultPlan } from '../src/care/plan.js';
import { PlanStore } from '../src/care/planStore.js';
import { loadFamily } from '../src/family/family.js';
import { FamilyStore } from '../src/family/familyStore.js';
import { createCircleRouter } from '../src/routes/circle.js';
import { settle, setup, situation } from './helpers.js';

// Starts from nothing, the way a new family does.
const path = join(mkdtempSync(join(tmpdir(), 'huddle-')), 'data', 'family.json');
const familyStore = FamilyStore.open(path);
const { family } = familyStore;
const t = setup({ family });
const plans = new PlanStore(t.db, family);
const app = express();
app.use(express.json());
app.use(createCircleRouter({ family, familyStore, engine: t.engine, plans, timeline: t.log }));
const server = createServer(app);
let base = '';

before(async () => {
  server.listen(0);
  await once(server, 'listening');
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const parent = {
  name: 'Ramesh Patel',
  address: 'Ramesh-ji',
  phone: '+91 98765 43210',
  city: 'Vadodara',
  timeZone: 'Asia/Kolkata',
  language: 'hi',
  home: 'Flat 302',
  spareKey: 'With the watchman',
  medicines: [{ name: 'Telma 40', usedFor: 'BP' }],
  pharmacy: 'Apollo',
  payment: '',
};
const person = (name: string, phone: string, more = {}): object => ({
  name,
  phone,
  relation: 'helper',
  city: 'Vadodara',
  timeZone: 'Asia/Kolkata',
  language: 'hi',
  skills: ['errands'],
  ...more,
});
async function send(method: string, to: string, details?: object): Promise<{ status: number; error?: string; id?: string }> {
  const res = await fetch(base + to, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ author: 'rahul', details }) });
  return { status: res.status, ...((await res.json()) as object) };
}

test('a new family adds the parent, then the helpers, and it is all still there after a restart', async () => {
  assert.equal((await send('POST', '/people', person('Raju', ''))).status, 409, 'the parent comes first');
  assert.equal((await send('PUT', '/parent', parent)).status, 200);
  assert.equal(family.parent.phone, '+919876543210', 'spaces are fine');
  assert.equal((await send('POST', '/people', person('Rahul', '+1 (408) 555-0101'))).id, 'rahul');
  assert.equal((await send('POST', '/people', person('Raju', '+91 98765 43211'))).id, 'raju');
  assert.equal((await send('POST', '/people', person('राजू भाई', ''))).id, 'person');

  assert.deepEqual(loadFamily(path), family);
  assert.ok(!readFileSync(path, 'utf8').includes('undefined'));
  assert.ok(t.timeline().includes('Rahul added Raju to the circle'));
});

test('mistakes that would matter in an emergency are caught', async () => {
  const tryPhone = async (phone: string): Promise<string | undefined> => (await send('POST', '/people', person('Asha', phone))).error;
  assert.match((await tryPhone('98765 43212')) ?? '', /country code/);
  assert.match((await tryPhone('+91 98765 4321')) ?? '', /10 digits/);
  assert.equal(await tryPhone('+91 98765 43210'), 'Ramesh-ji already has this phone number.');
  assert.equal(await tryPhone('+91 98765 43211'), 'Raju already has this phone number.');
  assert.match((await send('POST', '/people', person('raju', ''))).error ?? '', /already a raju/);
  assert.match((await send('PUT', '/parent', { ...parent, name: ' ' })).error ?? '', /name/);
  assert.equal((await send('PUT', '/parent', { ...parent, phone: '+1 408 555 0101' })).error, 'Rahul already has this phone number.');
  assert.equal(family.contacts.length, 3, 'nothing was half saved');
});

test('a blank phone number keeps the saved one', async () => {
  assert.equal((await send('PUT', '/people/raju', person('Raju', '', { relation: 'driver' }))).status, 200);
  assert.deepEqual([family.contacts[1]?.relation, family.contacts[1]?.phone], ['driver', '+919876543211']);
  assert.equal((await send('PUT', '/people/nobody', person('X', ''))).status, 409);
});

test('removing someone takes them out of the plan, and never leaves an emergency with nobody to call', async () => {
  const plan = defaultPlan(family);
  const rule = plan.rules[0];
  assert.ok(rule);
  rule.do.ring = [
    { contacts: ['raju'], seconds: 30 },
    { contacts: ['rahul'], seconds: 40 },
  ];
  plans.save(plan, 'Rahul', 'x');

  t.engine.report('CAdad', situation());
  await settle();
  assert.match((await send('DELETE', '/people/raju')).error ?? '', /calling the family right now/);
  t.engine.claim(t.incidentId(), 'raju');
  t.engine.join(t.incidentId());
  t.end('raju', 'completed');

  assert.equal((await send('DELETE', '/people/raju')).status, 200);
  assert.deepEqual(plans.latest()?.plan.rules[0]?.do.ring, [{ contacts: ['rahul'], seconds: 40 }], 'the rest of the plan stays');
  assert.match((await send('DELETE', '/people/rahul')).error ?? '', /only calls Rahul/);
});

test('the AI knows the medicines on his own calls only, and never the spare key', () => {
  const his = systemPrompt(family, 'hi', true);
  assert.match(his, /Telma 40 \(for BP\)/);
  assert.ok(!his.includes('watchman'));
  const stranger = systemPrompt(family, 'hi', false);
  assert.ok(!stranger.includes('Telma') && !stranger.includes('Flat 302'));
});
