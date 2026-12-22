// Spaces: any people, any tasks. Only the phone and the AI are fake.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';
import type { AiProvider } from '../src/ai/providers/types.js';
import { AccountStore } from '../src/accounts/accounts.js';
import { openDatabase } from '../src/db.js';
import { createDemo } from '../src/spaces/demo.js';
import { pendingTry, REPLY_MS, SpaceHub } from '../src/spaces/hub.js';
import type { MemberInput } from '../src/spaces/hub.js';
import { Requests } from '../src/spaces/requests.js';
import { SpaceStore } from '../src/spaces/store.js';
import type { Space } from '../src/spaces/store.js';
import { freeFrom, instantOf, isFree } from '../src/spaces/time.js';
import type { InviteView, Member, PlanResult, PlanStep, SpaceView, Task } from '../src/spaces/types.js';
import { settle } from './helpers.js';

Object.assign(process.env, {
  PUBLIC_URL: 'https://huddle.test',
  TWILIO_ACCOUNT_SID: 'ACtest',
  TWILIO_AUTH_TOKEN: 'test-token',
  TWILIO_PHONE_NUMBER: '+15005550006',
  VALIDATE_TWILIO_SIGNATURE: 'false',
});
const { createSpacesRouter } = await import('../src/routes/spaces.js');
const { createSpacePhoneRouter } = await import('../src/routes/spacePhone.js');
const { createAuthRouter } = await import('../src/accounts/auth.js');

const NOON = new Date('2027-01-12T12:00:00Z'); // a Tuesday
const numbers = { Dad: '+12025550101', Jack: '+12025550102', Bob: '+12025550103' };

const person = (name: string, more: Partial<MemberInput> = {}): MemberInput => ({
  name,
  phone: '',
  relation: '',
  skills: [],
  hours: null,
  timeZone: 'UTC',
  allowCalls: false,
  ...more,
});
const step = (title: string, people: Member[], more: Partial<PlanStep> = {}): PlanStep => ({
  title,
  details: '',
  skill: '',
  people: people.map((p) => p.id),
  due: null,
  after: [],
  ...more,
});

function setup(options: { live?: boolean; join?: boolean } = {}) {
  const sent: { to: string; body: string }[] = [];
  const called: string[] = [];
  const clock = { now: NOON };
  const failFor = new Set<string>();
  const store = new SpaceStore(openDatabase(':memory:'));
  const hub = new SpaceHub({
    store,
    publicUrl: 'https://huddle.test',
    now: () => clock.now,
    phone: {
      text: (to, body) => {
        if (failFor.has(to)) return Promise.reject(new Error('unverified number'));
        sent.push({ to, body });
        return Promise.resolve();
      },
      call: (to) => {
        called.push(to);
        return Promise.resolve();
      },
    },
  });
  const space = hub.create({ id: 'acc-sam', name: 'Sam' }, { name: 'Home', timeZone: 'UTC', live: options.live ?? false, phone: '+12025550100' });
  const add = (name: keyof typeof numbers, more: Partial<MemberInput> = {}): Member => {
    const member = hub.addMember(space, person(name, { phone: numbers[name], ...more }));
    if (options.join !== false) hub.joined(space, member, 'text');
    return member;
  };
  const start = (steps: PlanStep[], byOwner = true): Task[] => {
    const id = hub.addPlan(space, { title: 'Plan', steps }, byOwner ? hub.owner(space) : null, { start: true });
    return tasksOf(space, id);
  };
  const later = (ms: number): void => {
    clock.now = new Date(clock.now.getTime() + ms);
    hub.tick();
  };
  return { hub, store, space, sent, called, clock, failFor, add, start, later, owner: hub.owner(space) };
}
const tasksOf = (space: Space, planId: string): Task[] => [...space.tasks.values()].filter((t) => t.plan.id === planId);
const first = (tasks: Task[]): Task => {
  const [task] = tasks;
  assert.ok(task);
  return task;
};
const askedNow = (space: Space, task: Task): string | undefined => space.members.get(pendingTry(task)?.member ?? '')?.name;

test('an invited person gets a text, and joins by replying YES', () => {
  const { hub, space, sent, add } = setup({ live: true, join: false });
  const dad = add('Dad');
  assert.match(sent[0]?.body ?? '', /Sam invited you to "Home".*https:\/\/huddle\.test\/#\/join\//s);
  const result = hub.incoming(numbers.Dad, 'Yes!');
  assert.match('reply' in result ? result.reply : '', /Welcome to "Home"/);
  assert.equal(dad.status, 'joined');
  assert.equal(hub.view(space, hub.owner(space)).members.find((m) => m.name === 'Dad')?.phoneEnd, '0101', 'only the last digits are shown');
});

test('practice never sends anything, and its answers do not count when the space goes live', () => {
  const { hub, space, sent, called, add, start } = setup({ join: false });
  const dad = add('Dad', { allowCalls: true });
  hub.practiceText(space, dad, 'yes');
  const task = first(start([step('Cook', [dad])]));
  hub.answer(space, task, dad, 'yes');
  assert.deepEqual([sent.length, called.length], [0, 0]);

  hub.setLive(space, true);
  assert.equal(task.status, 'cancelled');
  assert.equal(dad.status, 'invited', 'nobody real agreed yet');
  assert.deepEqual(sent.map((s) => s.to), [numbers.Dad], 'the real invitation goes out');
});

test('nobody is asked before they join', () => {
  const { hub, space, add, start } = setup({ live: true, join: false });
  const dad = add('Dad');
  const task = first(start([step('Cook', [dad])]));
  assert.equal(task.status, 'waiting');
  assert.equal(task.problem, 'Waiting for Dad to join');
  hub.incoming(numbers.Dad, 'YES');
  assert.equal(askedNow(space, task), 'Dad');
});

test('a no goes to the next person, and the last no needs a decision', () => {
  const { hub, space, add, start } = setup();
  const [bob, jack] = [add('Bob'), add('Jack')];
  const task = first(start([step('Drive', [bob, jack])]));
  assert.equal(askedNow(space, task), 'Bob');
  hub.answer(space, task, bob, 'no');
  assert.equal(askedNow(space, task), 'Jack');
  hub.answer(space, task, jack, 'no');
  assert.equal(task.status, 'stuck');
  assert.equal(task.problem, 'Bob said no, Jack said no');
  hub.askPerson(space, task, bob);
  assert.equal(askedNow(space, task), 'Bob', 'the owner can ask someone again');
});

test('silence counts as no, but a late yes still works', () => {
  const { hub, space, add, start, later } = setup();
  const [bob, jack] = [add('Bob'), add('Jack')];
  const task = first(start([step('Drive', [bob, jack])]));
  later(REPLY_MS - 1000);
  assert.equal(askedNow(space, task), 'Bob');
  later(2000);
  assert.equal(askedNow(space, task), 'Jack');
  hub.answer(space, task, bob, 'yes');
  assert.equal(task.holder, bob.id);
  const told = hub.view(space, hub.owner(space)).messages.slice(-2).map((m) => m.text);
  assert.match(told[0] ?? '', /No need to do "Drive"/, 'Jack hears about it');
  assert.match(told[1] ?? '', /Bob said yes to "Drive"/, 'and so does the person who asked');
  assert.throws(() => { hub.answer(space, task, jack, 'yes'); }, /Bob is already doing this/);
});

test('the next step starts only when the one before it is done', () => {
  const { hub, space, add, start } = setup();
  const [bob, jack] = [add('Bob'), add('Jack')];
  const [drive, shop] = start([step('Drive', [bob]), step('Shop', [jack], { after: [0] })]);
  assert.ok(drive && shop);
  hub.answer(space, drive, bob, 'yes');
  assert.deepEqual([shop.status, shop.problem], ['waiting', 'After "Drive"']);
  assert.throws(() => { hub.askPerson(space, shop, bob); }, /earlier task/);
  hub.finish(space, drive, bob);
  assert.equal(askedNow(space, shop), 'Jack');
});

test('people are only asked in the hours they gave', () => {
  const { space, add, start, later } = setup();
  const evenings = { days: [2], from: '18:00', to: '21:00' };
  const [bob, jack] = [add('Bob', { hours: evenings }), add('Jack')];
  assert.equal(askedNow(space, first(start([step('A', [bob, jack])]))), 'Jack', 'someone free now goes first');
  const only = first(start([step('B', [bob])]));
  assert.deepEqual([only.status, only.problem], ['waiting', 'Huddle asks Bob at 18:00, when their hours start']);
  const tooLate = first(start([step('C', [bob], { due: { day: 0, time: '15:00' } })]));
  assert.equal(tooLate.status, 'stuck');
  later(6 * 3_600_000);
  assert.equal(askedNow(space, only), 'Bob');
});

test('autonomous mode finds someone else with the right skill, but never the person who asked', () => {
  const { hub, space, owner, add, start } = setup();
  hub.updateMember(space, owner, { skills: ['driving'] }, 'acc-sam');
  const bob = add('Bob');
  add('Dad', { skills: ['cooking'] });
  const jack = add('Jack', { skills: ['Driving at night'] });
  const task = first(start([step('Drive', [bob], { skill: 'driving' })]));
  hub.answer(space, task, bob, 'no');
  assert.equal(task.status, 'stuck');
  hub.setAutopilot(space, true);
  assert.equal(askedNow(space, task), 'Jack');
  hub.answer(space, task, jack, 'no');
  assert.equal(task.status, 'stuck');
});

test('a missed call becomes a text, and a text that fails moves on', async () => {
  const { hub, space, sent, called, failFor, add, start } = setup({ live: true });
  const [bob, jack] = [add('Bob', { allowCalls: true }), add('Jack')];
  failFor.add(numbers.Bob);
  const task = first(start([step('Drive', [bob, jack])]));
  assert.deepEqual(called, [numbers.Bob]);
  hub.callMissed(space, task, bob.id);
  await settle();
  assert.equal(askedNow(space, task), 'Jack');
  assert.match(bob.problem ?? '', /unverified number/);
  assert.match(sent.at(-1)?.body ?? '', /^Sam asks: can you do this\?\nDrive\nReply YES \d+ or NO \d+$/);
});

test('replies by text: numbers pick the task, and anything else is a new request', () => {
  const { hub, add, start } = setup({ live: true });
  const bob = add('Bob');
  const [a, b] = start([step('Shop', [bob]), step('Drive', [bob])]);
  assert.ok(a && b);
  const reply = (text: string): string => {
    const result = hub.incoming(numbers.Bob, text);
    return 'reply' in result ? result.reply : `request: ${result.request}`;
  };
  assert.match(reply('yes'), new RegExp(`YES ${String(a.code)}: Shop\nYES ${String(b.code)}: Drive`));
  assert.match(reply(`Yes ${String(b.code)}`), /Thank you/);
  assert.deepEqual([a.status, b.status], ['asking', 'accepted']);
  assert.match(reply('NO'), /No problem/);
  assert.match(reply('done'), /Great/);
  assert.equal(b.status, 'done');
  assert.equal(reply('Can someone lend me a ladder?'), 'request: Can someone lend me a ladder?');
  assert.match(reply('yes'), /nothing open/);
  assert.deepEqual(hub.incoming('+19995550000', 'YES'), { reply: 'This number is not in a Huddle space yet. Ask someone to invite you.' });
});

test('in a live space nobody else can allow calls for someone', () => {
  const { hub, space, add } = setup({ live: true });
  const bob = add('Bob');
  assert.throws(() => { hub.updateMember(space, bob, { allowCalls: true }, 'acc-sam'); }, /Only Bob can allow calls/);
  hub.incoming(numbers.Bob, 'calls');
  assert.equal(bob.allowCalls, true);
  hub.incoming(numbers.Bob, 'STOP');
  assert.equal(bob.allowCalls, false);
});

test('a workflow starts once on its day, and clears what was left from last time', () => {
  const { hub, space, add, clock, later } = setup();
  const bob = add('Bob');
  const { id } = hub.saveWorkflow(space, null, {
    name: 'Bins',
    prompt: '',
    steps: [step('Bins out', [bob], { due: { day: 0, time: '21:00' } })],
    repeat: { days: [2], time: '19:00' },
  });
  const runs = (): Task[] => [...space.tasks.values()].filter((t) => t.workflowId === id);
  later(3_600_000);
  assert.equal(runs().length, 0);
  clock.now = new Date('2027-01-12T19:00:05Z');
  hub.tick();
  hub.tick();
  assert.deepEqual(runs().map((t) => [t.status, t.due]), [['asking', '2027-01-12T21:00:00.000Z']]);
  clock.now = new Date('2027-01-19T19:00:05Z');
  hub.tick();
  assert.deepEqual(runs().map((t) => t.status), ['cancelled', 'asking']);
  assert.throws(() => { hub.removeMember(space, bob); }, /only Bob is asked/);
});

test('removing someone gives their task to the next person', () => {
  const { hub, space, add, start } = setup();
  const [bob, jack] = [add('Bob'), add('Jack')];
  const task = first(start([step('Drive', [bob, jack])]));
  hub.answer(space, task, bob, 'yes');
  hub.removeMember(space, bob);
  assert.equal(askedNow(space, task), 'Jack');
});

test('one reminder is sent when a task is due', () => {
  const { hub, space, owner, add, start, later } = setup();
  const bob = add('Bob');
  const task = first(start([step('Shop', [bob], { due: { day: 0, time: '13:00' } })]));
  hub.answer(space, task, bob, 'yes');
  later(3_700_000);
  later(60_000);
  const view = hub.view(space, owner);
  assert.equal(view.messages.filter((m) => m.text.startsWith('Is "Shop" done?')).length, 1);
  assert.equal(view.tasks[0]?.late, true);
});

test('spaces come back after a restart', () => {
  const { hub, store, space, add, start } = setup();
  const bob = add('Bob');
  const task = first(start([step('Shop', [bob])]));
  const again = new SpaceHub({ store, phone: { text: () => Promise.resolve(), call: () => Promise.resolve() }, publicUrl: '', now: () => NOON });
  const loaded = again.get(space.info.id);
  assert.ok(loaded);
  assert.deepEqual(again.view(loaded, again.owner(loaded)), hub.view(space, hub.owner(space)));
  const next = first(tasksOf(loaded, again.addPlan(loaded, { title: 'x', steps: [step('x', [bob])] }, null, { start: true })));
  assert.equal(next.code, task.code + 1);
});

test('the demo shows every state, and plays itself', () => {
  const { hub, clock } = setup();
  const demo = createDemo(hub, { id: 'acc-guest', name: 'You' }, 'UTC');
  const status = (): string[] => [...demo.tasks.values()].map((t) => t.status);
  const prepared = [...Array<string>(6).fill('done'), 'accepted', 'waiting', 'asking', 'stuck'];
  assert.deepEqual(status(), prepared);
  const helped = hub.view(demo, hub.owner(demo)).members.map((m) => `${m.name} ${String(m.helped)}`);
  assert.deepEqual(helped, ['You 0', 'Dad 0', 'Jack 0', 'Daniel 1', 'Bob 2', 'Rosa 3']);
  for (let i = 0; i < 60; i++) {
    clock.now = new Date(clock.now.getTime() + 1000);
    hub.tick();
  }
  assert.deepEqual(status(), prepared, 'the prepared tasks wait for the visitor');
  const jack = [...demo.members.values()].find((m) => m.name === 'Jack');
  assert.ok(jack);
  const task = first(tasksOf(demo, hub.addPlan(demo, { title: 'New', steps: [step('New', [jack])] }, null, { start: true })));
  for (let i = 0; i < 60; i++) {
    clock.now = new Date(clock.now.getTime() + 1000);
    hub.tick();
    if (task.status === 'accepted' && task.arrivedAt) assert.ok(task.eta, 'they said when they would get there');
  }
  assert.ok(task.status === 'done' || task.status === 'stuck');
  assert.throws(() => { hub.setLive(demo, true); }, /practice mode/);
});

test('hours over midnight, and clock changes', () => {
  const nights = { days: [2], from: '22:00', to: '06:00' };
  assert.equal(isFree(nights, 'UTC', new Date('2027-01-12T23:00:00Z')), true);
  assert.equal(isFree(nights, 'UTC', new Date('2027-01-13T05:00:00Z')), true);
  assert.equal(isFree(nights, 'UTC', new Date('2027-01-12T05:00:00Z')), false);
  assert.equal(freeFrom(nights, 'UTC', new Date('2027-01-13T07:00:00Z'))?.toISOString(), '2027-01-19T22:00:00.000Z');
  assert.equal(instantOf('America/New_York', '2027-03-13', '12:00', 1).toISOString(), '2027-03-14T16:00:00.000Z');
});

// ── Over real HTTP ───────────────────────────────────────────

const db = openDatabase(':memory:');
const texts: { to: string; body: string }[] = [];
const hub = new SpaceHub({
  store: new SpaceStore(db),
  publicUrl: 'https://huddle.test',
  phone: {
    text: (to, body) => {
      texts.push({ to, body });
      return Promise.resolve();
    },
    call: () => Promise.resolve(),
  },
});
let answers: object[] = [];
const planner: AiProvider = {
  name: 'fake',
  model: 'fake',
  complete: () => {
    const input = answers.shift();
    return input
      ? Promise.resolve({ refused: false, message: { role: 'assistant', text: '', toolCalls: [{ id: 'c', name: 'save_plan', input }] } })
      : Promise.reject(new Error('down'));
  },
};
const accounts = new AccountStore(db);
const requests = new Requests(hub, planner);
const app = express();
app.use('/api', express.json());
app.use('/api/auth', createAuthRouter(accounts, () => undefined));
app.use('/api', createSpacesRouter(hub, requests, accounts));
app.use('/spaces', express.urlencoded({ extended: false }), createSpacePhoneRouter(hub, requests));
const server = createServer(app);
let base = '';
before(async () => {
  server.listen(0);
  await once(server, 'listening');
  base = `http://localhost:${String((server.address() as AddressInfo).port)}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
async function http<T>(cookie: string, method: string, path: string, body?: object): Promise<{ status: number; body: T & { error?: string } }> {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as T & { error?: string } };
}
async function logIn(path: string, body?: object): Promise<string> {
  const res = await fetch(`${base}/api/auth/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  assert.equal(res.status, 200);
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}
const account = (name: string): object => ({ name, email: `${name}@example.com`.toLowerCase(), password: 'a long password' });

test('create a space, invite, join by link, plan, approve, answer and finish', async () => {
  const sam = await logIn('sign-up', account('Sam'));
  const { id } = (await http<{ id: string }>(sam, 'POST', '/spaces', { name: 'Home', timeZone: 'Europe/London', live: true })).body;
  const at = `/spaces/${id}`;
  const bad = await http(sam, 'POST', `${at}/members`, person('Bob', { phone: '555 0103' }));
  assert.match(bad.body.error ?? '', /country code/);
  await http(sam, 'POST', `${at}/members`, person('Bob', { phone: '+1 (202) 555-0103', timeZone: 'Europe/London' }));
  assert.equal(texts.at(-1)?.to, '+12025550103');
  const token = /join\/(\S+)/.exec(texts.at(-1)?.body ?? '')?.[1] ?? '';

  const invite = await http<InviteView>('', 'GET', `/invites/${token}`);
  assert.deepEqual([invite.body.inviter, invite.body.member.name, invite.body.member.phoneEnd], ['Sam', 'Bob', '0103']);
  assert.match((await http(sam, 'POST', `/invites/${token}/join`, {})).body.error ?? '', /logged in as Sam/);
  const bob = await logIn('sign-up', account('Bob'));
  assert.equal((await http(bob, 'GET', at)).status, 404, 'not in the space yet');
  assert.equal((await http(bob, 'POST', `/invites/${token}/join`, { skills: ['driving'], allowCalls: false })).status, 200);
  assert.equal((await http('', 'GET', `/invites/${token}`)).status, 404, 'a link works once');

  // The AI first gets a person wrong, and is told.
  const good = { title: 'Airport', steps: [{ title: 'Drive Sam', details: '', skill: 'driving', people: ['p2'], dueInDays: null, dueTime: null, after: [] }], repeat: null, notSupported: [] };
  answers = [{ ...good, steps: [{ ...good.steps[0], people: ['p9'] }] }, good];
  const asked = await http<PlanResult>(sam, 'POST', `${at}/requests`, { text: 'I need a ride to the airport' });
  assert.ok(asked.body.planId);
  const read = async (cookie: string): Promise<SpaceView> => (await http<SpaceView>(cookie, 'GET', at)).body;
  assert.equal((await read(sam)).tasks[0]?.status, 'draft', 'nothing starts before it is approved');
  assert.equal((await http(bob, 'POST', `${at}/plans/${asked.body.planId}/start`)).status, 403);
  await http(sam, 'POST', `${at}/plans/${asked.body.planId}/start`);
  assert.equal(texts.at(-1)?.to, '+12025550103');

  const view = await read(bob);
  const [task] = view.tasks;
  assert.ok(task);
  assert.match((await http(sam, 'POST', `${at}/tasks/${task.id}/answer`, { answer: 'yes', as: view.me })).body.error ?? '', /answer for themselves/);
  assert.equal((await http(bob, 'POST', `${at}/tasks/${task.id}/answer`, { answer: 'yes', as: view.me })).status, 200);
  assert.equal((await http(bob, 'POST', `${at}/tasks/${task.id}/done`, { as: view.me })).status, 200);
  assert.equal((await read(sam)).tasks[0]?.status, 'done');
  assert.deepEqual([view.members.every((m) => m.inviteToken === null), view.messages.every((m) => m.memberId === view.me)], [true, true], 'helpers see no links, and only their own messages');
  assert.equal((await http(bob, 'PATCH', at, { name: 'Mine' })).status, 403);

  answers = [];
  assert.equal((await http(sam, 'POST', `${at}/requests`, { text: 'Help' })).status, 502);
  // Some AIs write "None" for nothing, and give a deadline that has passed.
  answers = [{ ...good, repeat: 'None', steps: [{ ...good.steps[0], dueInDays: 0, dueTime: '00:00' }] }];
  const sloppy = await http<PlanResult>(sam, 'POST', `${at}/requests`, { text: 'A ride by midnight last night' });
  assert.match(sloppy.body.notSupported[0] ?? '', /00:00 has already passed/);
  assert.equal((await read(sam)).tasks.find((t) => t.plan.id === sloppy.body.planId)?.due, null);

  // Weaker models give the job to the person who asked, or write who does it into the title.
  const [doer] = good.steps[0]?.people ?? [];
  answers = [
    { ...good, steps: [{ ...good.steps[0], title: 'Ask someone to drive' }] },
    { ...good, steps: [{ ...good.steps[0], title: 'Drive to the airport', people: ['p1', doer] }] },
  ];
  const fixed = await http<PlanResult>(sam, 'POST', `${at}/requests`, { text: 'Someone to drive me' });
  const [drive] = (await read(sam)).tasks.filter((t) => t.plan.id === fixed.body.planId);
  assert.equal(drive?.title, 'Drive to the airport');
  assert.ok(drive.people.length === 1 && drive.people[0] !== (await read(sam)).me, 'Sam is not asked to drive Sam');

  answers = [{ ...good, repeat: { days: [2], time: '19:00' } }];
  const repeated = await http<PlanResult>(sam, 'POST', `${at}/requests`, { text: 'Every Tuesday…' });
  assert.deepEqual([repeated.body.planId, repeated.body.workflow?.repeat?.time], [null, '19:00'], 'a workflow is checked before it is saved');
});

test('guests get a demo, and can never reach real people', async () => {
  const guest = await logIn('guest');
  const { id } = (await http<{ id: string }>(guest, 'POST', '/spaces/demo', { timeZone: 'UTC' })).body;
  const before = texts.length;
  const view = (await http<SpaceView>(guest, 'GET', `/spaces/${id}`)).body;
  assert.equal(view.members.length, 6);
  assert.match((await http(guest, 'PATCH', `/spaces/${id}`, { live: true })).body.error ?? '', /Create an account/);
  assert.match((await http(guest, 'POST', '/spaces', { name: 'x', timeZone: 'UTC', live: true })).body.error ?? '', /Create an account/);
  const other = await logIn('guest');
  assert.equal((await http(other, 'GET', `/spaces/${id}`)).status, 404);
  assert.equal(texts.length, before);
  assert.equal(accounts.count(), 2, 'guests are not counted as accounts');
});

test('Twilio webhooks: a text, and a call that asks', async () => {
  const space = hub.create({ id: 'z', name: 'Zoe' }, { name: 'Z', timeZone: 'UTC', live: true, phone: '' });
  const ana = hub.addMember(space, person('Ana', { phone: '+12025550177', allowCalls: true }));
  const post = async (path: string, body: Record<string, string>): Promise<string> =>
    (await fetch(base + path, { method: 'POST', body: new URLSearchParams(body) })).text();
  assert.match(await post('/spaces/sms', { From: '+12025550177', Body: 'Yes' }), /<Message>Welcome to/);
  const planId = hub.addPlan(space, { title: 'P', steps: [step('Feed the cat', [ana])] }, null, { start: true });
  const task = first(tasksOf(space, planId));
  const query = new URLSearchParams({ space: space.info.id, task: task.id, member: ana.id }).toString();
  const asked = await post(`/spaces/ask?${query}`, {});
  assert.match(asked, /<ConversationRelay[^>]*url="wss:\/\/huddle\.test\/relay\/space"[^>]*ignoreBackchannel="true"/);
  assert.match(asked, /calling for Z\. Feed the cat\. Can you do it\?/);
  const broken = await post(`/spaces/call-ended?${query}`, { SessionStatus: 'failed', CallStatus: 'in-progress' });
  assert.match(broken, /<Redirect>[^<]*\/spaces\/ask\?[^<]*simple=1/, 'the simple voice takes over');
  assert.match(await post(`/spaces/ask?${query}&simple=1`, {}), /<Gather.*Feed the cat\. Can you do it\?/s);
  assert.match(await post(`/spaces/ask-answer?${query}`, { SpeechResult: 'Sure, I can.' }), /thank you/);
  assert.equal(task.holder, ana.id);
  await post(`/spaces/ask-status?${query}`, { CallStatus: 'completed' });
  assert.equal(task.status, 'accepted');
  assert.match(await post(`/spaces/ask?${query}`, {}), /already taken care of/);
});

test('the page gets a change without asking again', async () => {
  const guest = await logIn('guest');
  const { id } = (await http<{ id: string }>(guest, 'POST', '/spaces/demo', { timeZone: 'UTC' })).body;
  const abort = new AbortController();
  const res = await fetch(`${base}/api/spaces/${id}/live`, { headers: { cookie: guest }, signal: abort.signal });
  assert.ok(res.body);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const until = async (pattern: RegExp): Promise<void> => {
    let all = '';
    while (!pattern.test(all)) {
      const { value, done } = await reader.read();
      assert.ok(!done, 'the stream ended');
      all += value;
    }
  };
  await until(/"name":"Demo family"/);
  await http(guest, 'PATCH', `/spaces/${id}`, { autopilot: true });
  await until(/"autopilot":true/);
  abort.abort();
});

test('a helper says when they will get there, texts HERE, and the owner hears when nobody can help', () => {
  const { hub, space, sent, add, owner } = setup({ live: true });
  const dad = add('Dad');
  const bob = add('Bob');
  const jack = add('Jack');
  const id = hub.addPlan(space, { title: 'Dad fell', steps: [step('Help Dad up', [bob])] }, dad, { start: true, ask: 'I fell in the kitchen' });
  const task = first(tasksOf(space, id));
  assert.equal(task.plan.ask, 'I fell in the kitchen', 'the request keeps their own words');
  hub.answer(space, task, bob, 'yes', '', 10);
  assert.equal(task.eta, new Date(NOON.getTime() + 10 * 60_000).toISOString());
  assert.match(sent.at(-1)?.body ?? '', /there in about 10 minutes/, 'Dad hears when Bob will be there');

  hub.incoming(numbers.Bob, 'here');
  assert.ok(task.arrivedAt, 'HERE by text says he got there');
  assert.equal(sent.at(-1)?.body, 'Bob is there now.');
  assert.throws(() => { hub.arrived(space, task, jack); }, /Only the person doing this/);

  const other = first(tasksOf(space, hub.addPlan(space, { title: 'Lift', steps: [step('Drive Dad', [jack])] }, dad, { start: true })));
  hub.answer(space, other, jack, 'no');
  assert.equal(other.status, 'stuck');
  assert.ok(sent.some((t) => t.to === owner.phone && t.body.includes('Nobody could do "Drive Dad" for Dad')), 'the owner is told');
});
