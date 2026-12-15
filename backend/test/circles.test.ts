// The family page's API over real HTTP: circles, people, workflows, activity.
// Only the phone and the AI are fake.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';
import type { AiProvider, Completion } from '../src/ai/providers/types.js';
import { CircleHub } from '../src/circles/hub.js';
import type { ActivityView, CircleDetail, CircleSummary, DraftResponse, WorkflowView } from '../src/dashboard/types.js';
import { openDatabase } from '../src/db.js';
import { FakePhone, settle, situation } from './helpers.js';

Object.assign(process.env, {
  PUBLIC_URL: 'https://huddle.test',
  TWILIO_ACCOUNT_SID: 'ACtest',
  TWILIO_AUTH_TOKEN: 'test-token',
  TWILIO_PHONE_NUMBER: '+15005550006',
});
const { createApiRouter } = await import('../src/routes/api.js');

const KEY = 'family-secret';
const emergency = {
  when: { trigger: 'emergency' },
  check: { days: 'any', tries: 1, minutesBetweenTries: 10 },
  do: { ring: [{ contacts: ['priya', 'raju'], seconds: 30 }] },
};
const bills = { ...emergency, when: { trigger: 'bill' }, do: { ring: [{ contacts: ['priya'], seconds: 30 }] } };
let answer: object = { title: 'Falls', removeRules: [], addRules: [emergency], removeQuietHours: [], setQuietHours: [], notSupported: [] };
let aiIsDown = false;
const planner: AiProvider = {
  name: 'fake',
  model: 'fake',
  complete: (): Promise<Completion> =>
    aiIsDown
      ? Promise.reject(new Error('rate limited'))
      : Promise.resolve({ refused: false, message: { role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'save_workflow', input: answer }] } }),
};

const db = openDatabase(':memory:');
const phones = new Map<string, FakePhone>();
const hub = new CircleHub({
  db,
  phoneFor: (id) => {
    const phone = new FakePhone();
    phones.set(id, phone);
    return phone;
  },
  now: () => new Date('2027-01-12T16:00:00Z'),
});
const app = express();
app.use('/api', createApiRouter({ hub, planner, accessKey: KEY }));
const server = createServer(app);
let base = '';

before(async () => {
  server.listen(0);
  await once(server, 'listening');
  base = `http://localhost:${String((server.address() as AddressInfo).port)}/api`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const headers = { cookie: `huddle_family=${KEY}`, 'content-type': 'application/json' };
interface Answer {
  error?: string;
  id?: string;
}
async function call(method: string, path: string, body?: object): Promise<{ status: number; body: Answer }> {
  const res = await fetch(base + path, { method, headers, ...(body && { body: JSON.stringify(body) }) });
  return { status: res.status, body: (await res.json()) as Answer };
}
/** Reads what the page would show. */
async function read<T>(path: string): Promise<T> {
  return (await call('GET', path)).body as T;
}
async function draft(body: object): Promise<DraftResponse> {
  return (await call('POST', at('/workflows/draft'), body)).body as DraftResponse;
}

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
  job: 'Brings medicines',
  ...more,
});

let circleId = '';
const at = (path = ''): string => `/circles/${circleId}${path}`;

test('nothing can be read or changed without the private link', async () => {
  const stranger = { cookie: 'huddle_family=wrong', 'content-type': 'application/json' };
  for (const path of ['/circles', '/live']) assert.equal((await fetch(base + path, { headers: stranger })).status, 401);
  assert.equal((await fetch(`${base}/circles`, { method: 'POST', headers: stranger, body: '{}' })).status, 401);
  const signedIn = await fetch(`${base}/sign-in`, { method: 'POST', headers: stranger, body: JSON.stringify({ key: KEY }) });
  assert.match(signedIn.headers.get('set-cookie') ?? '', /HttpOnly; SameSite=Strict/);
  assert.equal((await fetch(`${base}/demo`, { method: 'POST', headers })).status, 404, 'there is no demo');
});

test('a circle is made, then the person it looks after, then the people who help', async () => {
  const made = await call('POST', '/circles', { name: "Papa's circle" });
  circleId = made.body.id ?? '';
  assert.ok(circleId);
  assert.equal((await call('POST', at('/people'), { details: person('Raju', '') })).status, 409, 'the parent comes first');
  assert.equal((await call('PUT', at('/parent'), { details: parent })).status, 200);
  assert.equal((await call('POST', at('/people'), { author: '', details: person('Priya', '+91 98765 43211', { skills: ['health'] }) })).body.id, 'priya');
  assert.equal((await call('POST', at('/people'), { author: 'priya', details: person('Raju', '+91 98765 43212') })).body.id, 'raju');

  const body = await read<CircleDetail>(at());
  assert.deepEqual(body.setup, { info: true, people: true, workflows: false });
  assert.equal(body.people[1]?.job, 'Brings medicines');
  const list = await read<CircleSummary[]>('/circles');
  assert.equal(list[0]?.parent?.address, 'Ramesh-ji');
});

test('full phone numbers never reach the page', async () => {
  const text = JSON.stringify((await call('GET', at())).body);
  assert.ok(!text.includes('9876543210') && !text.includes('9876543211'));
  assert.match(text, /"phone":"3210"/);
});

test('mistakes that would matter in an emergency are caught', async () => {
  const tryPhone = async (phone: string): Promise<string | undefined> => (await call('POST', at('/people'), { details: person('Asha', phone) })).body.error;
  assert.match((await tryPhone('98765 43219')) ?? '', /country code/);
  assert.match((await tryPhone('+91 98765 4321')) ?? '', /10 digits/);
  assert.equal(await tryPhone('+91 98765 43210'), 'Ramesh-ji already has this phone number.');
  assert.match((await call('POST', at('/people'), { details: person('raju', '') })).body.error ?? '', /already a raju/);

  const other = (await call('POST', '/circles', { name: 'Another family' })).body.id ?? '';
  const taken = await call('PUT', `/circles/${other}/parent`, { details: parent });
  assert.match(taken.body.error ?? '', /Another circle already looks after/);
  assert.equal((await call('DELETE', `/circles/${other}`)).status, 200);
});

test('a workflow is written in English, checked, saved, and can be turned off', async () => {
  const first = await draft({ prompt: 'If Papa falls, call Priya and Raju together', author: 'priya' });
  assert.equal(first.title, 'Falls');
  assert.match(first.lines[0] ?? '', /ring Priya and Raju at the same time/);
  assert.deepEqual(first.problems, []);

  const saved = await call('POST', at('/workflows'), { name: 'Falls', prompt: 'If Papa falls…', plan: first.plan, author: 'priya' });
  assert.equal(saved.status, 200);
  const workflowId = saved.body.id ?? '';

  // A second workflow for the same thing would fight the first.
  const again = await call('POST', at('/workflows'), { name: 'Falls again', prompt: 'x', plan: first.plan });
  assert.match(again.body.error ?? '', /“Falls” already decides what happens for a fall/);

  answer = { ...answer, title: 'Bills', addRules: [bills] };
  const second = await draft({ prompt: 'Bills go to Priya' });
  assert.equal((await call('POST', at('/workflows'), { name: second.title, prompt: 'Bills go to Priya', plan: second.plan })).status, 200);

  const list = await read<WorkflowView[]>(at('/workflows'));
  assert.deepEqual(list.map((w) => [w.name, w.enabled, w.author]), [['Falls', true, 'Priya'], ['Bills', true, null]]);

  assert.equal((await call('PATCH', at(`/workflows/${workflowId}`), { enabled: false })).status, 200);
  assert.equal(hub.get(circleId)?.workflows.current().rules.find((r) => r.when.trigger === 'emergency')?.do.ring[0]?.contacts.length, 2, 'the safety net rings everyone');
  assert.equal((await call('PATCH', at(`/workflows/${workflowId}`), { enabled: true })).status, 200);
});

test('when the AI fails, the family gets a plain message', async () => {
  aiIsDown = true;
  const res = await call('POST', at('/workflows/draft'), { prompt: 'call everyone' });
  aiIsDown = false;
  assert.equal(res.status, 502);
  assert.match(res.body.error ?? '', /couldn't turn that into a workflow/);
});

test('every run shows which workflow it followed, what happened and how it ended', async () => {
  const circle = hub.get(circleId);
  assert.ok(circle);
  circle.engine.parentConnected('CAdad', { say: () => undefined, moveToConference: () => undefined });
  circle.timeline.said('CAdad', 'parent', 'मैं गिर गया');
  circle.engine.report('CAdad', situation());
  await settle();

  const live = await read<ActivityView>(at('/activity'));
  assert.equal(live.live?.kind, 'emergency');
  const run = live.runs[0];
  assert.ok(run);
  assert.equal(run.workflow?.name, 'Falls');
  assert.deepEqual(run.conversation.map((l) => l.text), ['मैं गिर गया']);
  assert.ok(run.events.some((e) => e.text === 'Ringing Priya and Raju'));
  assert.equal((await call('DELETE', at('/people/raju'))).body.error, 'Huddle is calling the family right now. Try again when that is over.');

  const { id } = run;
  circle.engine.claim(id, 'priya');
  circle.engine.join(id);
  const phone = phones.get(circleId);
  circle.engine.contactCallEnded(id, 'priya', phone?.lastCall('priya') ?? '', 'completed');
  assert.equal((await call('POST', at(`/runs/${id}/done`), { author: 'priya' })).status, 200);
  const done = await read<ActivityView>(at('/activity'));
  assert.equal(done.runs[0]?.status, 'done');
  assert.ok(done.log.some((e) => e.text === 'Priya added Raju'));
});

test('removing someone takes them out of the workflows, and never leaves one with nobody to call', async () => {
  assert.equal((await call('DELETE', at('/people/raju'))).status, 200);
  const falls = hub.get(circleId)?.workflows.list().find((w) => w.name === 'Falls');
  assert.deepEqual(falls?.plan.rules[0]?.do.ring, [{ contacts: ['priya'], seconds: 30 }]);
  assert.match((await call('DELETE', at('/people/priya'))).body.error ?? '', /In “Falls”, only Priya is called/);
});

test('circles are saved, and come back after a restart', () => {
  const again = new CircleHub({ db, phoneFor: () => new FakePhone() });
  const circle = again.get(circleId);
  assert.ok(circle);
  assert.equal(circle.family.parent.phone, '+919876543210');
  assert.deepEqual(circle.family.contacts.map((c) => c.id), ['priya']);
  assert.equal(circle.workflows.list().length, 2);
  assert.equal(circle.huddles.latest(10).length, 1);
});
