// Someone calls Huddle, over real HTTP and WebSockets signed the way Twilio signs.
// Only the phone and the AI are fake.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import twilio from 'twilio';
import WebSocket from 'ws';
import { AccountStore } from '../src/accounts/accounts.js';
import type { AiProvider, CompletionRequest, ToolCall } from '../src/ai/providers/types.js';
import { CircleHub } from '../src/circles/hub.js';
import { openDatabase } from '../src/db.js';
import { SpaceHub } from '../src/spaces/hub.js';
import type { MemberInput } from '../src/spaces/hub.js';
import type { Space } from '../src/spaces/store.js';
import { SpaceStore } from '../src/spaces/store.js';
import type { Member, Task } from '../src/spaces/types.js';
import { FakePhone } from './helpers.js';

const PUBLIC_URL = 'https://huddle.test';
const TOKEN = 'test-token';
Object.assign(process.env, {
  PUBLIC_URL,
  TWILIO_ACCOUNT_SID: 'ACtest',
  TWILIO_AUTH_TOKEN: TOKEN,
  TWILIO_PHONE_NUMBER: '+15005550006',
  MAX_CALLS_PER_HOUR: '1000',
});
const { createApp } = await import('../src/app.js');

type Reply = string | { text?: string; tools: [name: string, input: object][] };
/** What the AI does next, in order. A function waits for the test. */
let script: (Reply | (() => Promise<Reply>))[] = [];
let seen: CompletionRequest[] = [];
const provider: AiProvider = {
  name: 'fake',
  model: 'fake',
  async complete(request) {
    seen.push({ ...request, messages: [...request.messages] });
    // Plain words need no action first.
    if (request.mustUseTool && (typeof script[0] === 'string' || !script[0])) {
      if (!script[0]) throw new Error('the AI is down');
      return { refused: false, message: { role: 'assistant', text: '', toolCalls: [{ id: 'c', name: 'just_talk', input: {} }] } };
    }
    const next = script.shift();
    if (next === undefined) throw new Error('the AI is down');
    const reply = typeof next === 'function' ? await next() : next;
    const { text = '', tools } = typeof reply === 'string' ? { text: reply, tools: [] } : reply;
    if (text) request.onText(text);
    const toolCalls: ToolCall[] = tools.map(([name, input], i) => ({ id: `c${String(i)}`, name, input }));
    return { refused: false, message: { role: 'assistant', text, toolCalls } };
  },
};
/** The plan the planner writes: people by name, best first. */
let planFor: () => Promise<string[]> = () => Promise.resolve([]);
const planner: AiProvider = {
  name: 'fake',
  model: 'fake',
  async complete({ system }) {
    const names = await planFor();
    const people = names.map((name) => new RegExp(`id "(p\\d+)": ${name}`).exec(system)?.[1] ?? 'nobody');
    const step = { title: "Feed Bob's cat", details: '', skill: 'pets', people, dueInDays: null, dueTime: null, after: [] };
    const input = { title: 'Cat', steps: names.length > 0 ? [step] : [], repeat: null, notSupported: [] };
    return { refused: false, message: { role: 'assistant', text: '', toolCalls: [{ id: 'p', name: 'save_plan', input }] } };
  },
};

const db = openDatabase(':memory:');
const texts: { to: string; body: string }[] = [];
const spaces = new SpaceHub({
  store: new SpaceStore(db),
  publicUrl: PUBLIC_URL,
  number: '+15005550006',
  phone: {
    text: (to, body) => {
      texts.push({ to, body });
      return Promise.resolve();
    },
    call: () => Promise.resolve(),
  },
});
const accounts = new AccountStore(db);
const circles = new CircleHub({ db, phoneFor: () => new FakePhone() });
const server = createApp({ hub: circles, provider, planner, accounts, spaces, requestPlanner: planner, callPlanner: planner });
let port = 0;

before(async () => {
  server.listen(0);
  await once(server, 'listening');
  port = (server.address() as AddressInfo).port;
});
after(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  script = [];
  seen = [];
  planFor = () => Promise.resolve([]);
  texts.length = 0;
});

let nextPhone = 1000;
const person = (name: string, more: Partial<MemberInput> = {}): MemberInput => ({
  name,
  phone: `+1202555${String(nextPhone++)}`,
  relation: '',
  skills: [],
  hours: null,
  timeZone: 'UTC',
  allowCalls: false,
  ...more,
});
function liveSpace(name = 'Home'): { space: Space; add: (name: string) => Member } {
  const space = spaces.create({ id: `owner-${name}`, name: 'Alex' }, { name, timeZone: 'UTC', live: true, phone: '' });
  const add = (who: string): Member => {
    const member = spaces.addMember(space, person(who));
    spaces.joined(space, member, 'text');
    return member;
  };
  return { space, add };
}
const only = (space: Space): Task => {
  const [task, ...others] = [...space.tasks.values()];
  assert.ok(task && others.length === 0);
  return task;
};

async function post(path: string, params: Record<string, string>): Promise<string> {
  const signature = twilio.getExpectedTwilioSignature(TOKEN, PUBLIC_URL + path, params);
  const body = new URLSearchParams(params);
  return (await fetch(`http://localhost:${String(port)}${path}`, { method: 'POST', headers: { 'X-Twilio-Signature': signature }, body })).text();
}

async function until(done: () => boolean, what: string): Promise<void> {
  // Huddle waits until its last words have been spoken before it says anything new.
  const deadline = Date.now() + 10_000;
  while (!done()) {
    assert.ok(Date.now() < deadline, `timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

class Call {
  private readonly received: Record<string, unknown>[] = [];
  constructor(readonly ws: WebSocket) {
    ws.on('message', (raw: Buffer) => this.received.push(JSON.parse(raw.toString('utf8')) as Record<string, unknown>));
  }
  send(message: object): void {
    this.ws.send(JSON.stringify(message));
  }
  get heard(): string {
    return this.received.map((m) => (m.type === 'text' ? String(m.token) : '')).join('');
  }
  get replies(): number {
    return this.received.filter((m) => m.last === true).length;
  }
  get ended(): boolean {
    return this.received.some((m) => m.type === 'end');
  }
  /** Says something and waits for the whole reply. */
  async say(voicePrompt: string): Promise<string> {
    const { replies } = this;
    const before = this.heard.length;
    this.send({ type: 'prompt', voicePrompt, lang: 'en-US', last: true });
    await until(() => this.replies > replies, `a reply to "${voicePrompt}"`);
    return this.heard.slice(before);
  }
  async hangUp(): Promise<void> {
    this.ws.close();
    await once(this.ws, 'close');
  }
}

/** Calls the number, and connects the conversation like Twilio does. */
async function call(from: string): Promise<{ greeting: string; call: Call }> {
  const twiml = await post('/voice/incoming', { From: from, CallSid: 'CA1' });
  const greeting = (/welcomeGreeting="([^"]*)"/.exec(twiml)?.[1] ?? '').replaceAll('&apos;', "'").replaceAll('&quot;', '"');
  const signature = twilio.getExpectedTwilioSignature(TOKEN, 'wss://huddle.test/relay/space', {});
  const ws = new WebSocket(`ws://localhost:${String(port)}/relay/space`, { headers: { 'X-Twilio-Signature': signature } });
  const live = new Call(ws);
  await once(ws, 'open');
  live.send({ type: 'setup', callSid: 'CA1', from, to: '+15005550006', customParameters: { greeting } });
  return { greeting, call: live };
}

const NEED_CAT = { tools: [['plan_request', { request: 'Someone to feed my cat' }]] } satisfies Reply;
const START = { tools: [['start_plan', {}]] } satisfies Reply;

test('Bob calls, hears the plan, says yes, and hears when Rosa agrees', async () => {
  const { space, add } = liveSpace();
  const [bob, rosa, jack] = [add('Bob'), add('Rosa'), add('Jack')];
  planFor = () => Promise.resolve(['Rosa', 'Jack']);
  texts.length = 0;

  const { greeting, call: live } = await call(bob.phone);
  assert.equal(greeting, "Hi Bob, it's Huddle. What do you need?");
  await until(() => spaces.view(space, bob).onCall.includes(bob.id), 'the page shows the call');
  assert.equal(spaces.view(space, bob).number, '+15005550006');

  script = [NEED_CAT];
  assert.equal(await live.say('I need someone to feed my cat'), "Let me see who can help. I'll ask Rosa to feed your cat, and if they can't, Jack. Is that right?");
  assert.equal(space.tasks.size, 0, 'nothing starts before the yes');
  assert.equal(texts.length, 0);

  script = [START];
  assert.equal(await live.say('Yes please'), "Great, I'm asking Rosa now. I'll let you know when I hear back.");
  assert.match(seen.at(-1)?.system ?? '', /It has NOT started and nobody was asked:\n1\. "Feed Bob's cat"; ask Rosa, and if they can’t, Jack/);
  const task = only(space);
  assert.deepEqual([task.status, task.requestedBy, task.people], ['asking', bob.id, [rosa.id, jack.id]], 'no approval needed');
  assert.match(texts[0]?.body ?? '', /^Bob asks: can you do this\?\nFeed Bob's cat/);

  await post('/spaces/sms', { From: rosa.phone, Body: 'Yes' });
  await until(() => live.heard.includes('Rosa said yes to "Feed your cat"'), 'Bob hears it in the call');
  assert.ok(!texts.some((t) => t.to === bob.phone), 'so he gets no text about it');

  script = [{ text: 'never spoken', tools: [['hang_up', {}]] }, 'Bye Bob!'];
  assert.equal((await live.say('Great, bye')).trim(), 'Bye Bob!');
  await until(() => live.ended, 'the call ends after the goodbye');
  await live.hangUp();
  await until(() => spaces.view(space, bob).onCall.length === 0, 'the page shows the call is over');
  const kept = spaces.view(space, spaces.owner(space)).messages.filter((m) => m.channel === 'call');
  assert.ok(kept.some((m) => m.from === 'member' && m.memberId === bob.id), 'the call is kept for the page');

  texts.length = 0;
  await post('/spaces/sms', { From: rosa.phone, Body: 'Done' });
  assert.match(texts.find((t) => t.to === bob.phone)?.body ?? '', /^All done: Cat\. Rosa finished/, 'after the call, news comes by text');
});

test('the AI cannot start a plan the caller has not heard', async () => {
  const { space, add } = liveSpace();
  const bob = add('Bob');
  add('Rosa');
  planFor = () => Promise.resolve(['Rosa']);
  const { call: live } = await call(bob.phone);
  script = [{ tools: [...NEED_CAT.tools, ...START.tools] }];
  assert.match(await live.say('Feed my cat'), /I'll ask Rosa to feed your cat\. Is that right\?$/);
  assert.equal(space.tasks.size, 0);
  script = [START];
  await live.say('Yes');
  assert.equal(space.tasks.size, 1);
  await live.hangUp();
});

test('talking while Huddle plans loses nothing, and an early yes starts nothing', async () => {
  const { space, add } = liveSpace();
  const bob = add('Bob');
  add('Rosa');
  let finishPlan = (): void => undefined;
  planFor = () =>
    new Promise((resolve) => {
      finishPlan = () => {
        resolve(['Rosa']);
      };
    });
  const { call: live } = await call(bob.phone);
  script = [NEED_CAT];
  live.send({ type: 'prompt', voicePrompt: 'Feed my cat', lang: 'en-US', last: true });
  await until(() => live.heard.includes('Let me see who can help.'), 'the wait is filled');
  script = [START];
  live.send({ type: 'interrupt', utteranceUntilInterrupt: 'Let me', durationUntilInterruptMs: 200 });
  const reply = live.say('Yes, hello?');
  await new Promise((resolve) => setTimeout(resolve, 50));
  finishPlan();
  assert.match(await reply, /Is that right\?$/);
  assert.equal(space.tasks.size, 0, 'they had not heard the plan yet');

  const history = seen.at(-1)?.messages ?? [];
  const calls = history.flatMap((m) => (m.role === 'assistant' ? m.toolCalls : []));
  const answers = history.flatMap((m) => (m.role === 'tool' ? m.results : []));
  assert.equal(calls.length, answers.length, 'every tool call has its result');
  await live.hangUp();
});

test('an interruption keeps only what was heard', async () => {
  const { add } = liveSpace();
  const { call: live } = await call(add('Bob').phone);
  script = ['Rosa is picking up the parcel, and Jack is watering the plants.'];
  await live.say('What is going on?');
  live.send({ type: 'interrupt', utteranceUntilInterrupt: 'Rosa is picking up', durationUntilInterruptMs: 500 });
  script = ['Sure.'];
  await live.say('Wait');
  const history = seen.at(-1)?.messages.flatMap((m) => (m.role === 'tool' || !m.text ? [] : [m.text]));
  assert.deepEqual(history, ['What is going on?', 'Rosa is picking up …', 'Wait']);
  await live.hangUp();
});

test('calling back about a question, with a condition the asker hears', async () => {
  const { space, add } = liveSpace();
  const [bob, rosa] = [add('Bob'), add('Rosa')];
  const step = { title: 'Fix the tap', details: '', skill: '', people: [rosa.id], due: null, after: [] };
  spaces.addPlan(space, { title: 'Tap', steps: [step] }, bob, { start: true });
  const task = only(space);
  const { greeting, call: live } = await call(rosa.phone);
  assert.equal(greeting, "Hi Rosa, it's Huddle. Bob hopes you can do this: Fix the tap. Can you?");
  script = [{ tools: [['answer_task', { task: task.code, answer: 'yes', note: 'only after 6 PM' }]] }];
  assert.equal(await live.say('Yes, but only after 6'), "Great, thank you! I'll let Bob know. Anything else?");
  assert.equal(task.holder, rosa.id);
  assert.match(texts.at(-1)?.body ?? '', /Rosa said yes to "Fix the tap"\. They said: only after 6 PM/);
  assert.equal(texts.at(-1)?.to, bob.phone);

  script = [{ tools: [['cancel_task', { task: task.code }]] }, 'Only Bob can do that.'];
  await live.say('Delete it');
  assert.equal(task.status, 'accepted', 'only the asker or the owner can drop it');
  script = [{ tools: [['finish_task', { task: task.code }]] }];
  await live.say('Actually it is done');
  assert.equal(task.status, 'done');
  await live.hangUp();
});

test('never hangs up on someone who is hurt', async () => {
  const { add } = liveSpace();
  const { call: live } = await call(add('Bob').phone);
  script = [{ tools: [['hang_up', {}]] }, 'Please call your local emergency number now.'];
  assert.equal(await live.say('I fell and I think my leg is broken'), 'Please call your local emergency number now.');
  script = ['I am still here.'];
  assert.equal(await live.say('Are you there?'), 'I am still here.');
  await live.hangUp();
});

test('one sentence never drops everything', async () => {
  const { space, add } = liveSpace();
  const [bob, rosa] = [add('Bob'), add('Rosa')];
  const step = { title: 'Fix the tap', details: '', skill: '', people: [rosa.id], due: null, after: [] };
  spaces.addPlan(space, { title: 'Tap', steps: [step] }, bob, { start: true });
  const task = only(space);
  const { call: live } = await call(bob.phone);
  script = [{ tools: [['cancel_task', { task: task.code }]] }, 'Which one?'];
  await live.say('Tell everyone the plans are cancelled');
  assert.equal(task.status, 'asking');
  script = [{ tools: [['cancel_task', { task: task.code }]] }];
  await live.say('Just the tap');
  assert.equal(task.status, 'cancelled');
  await live.hangUp();
});

test('changing a plan never gives the job to the caller', async () => {
  const { add } = liveSpace();
  const bob = add('Bob');
  add('Rosa');
  add('Jack');
  planFor = () => Promise.resolve(['Rosa']);
  const { call: live } = await call(bob.phone);
  script = [NEED_CAT];
  await live.say('Someone to feed my cat');
  planFor = () => Promise.resolve(['Bob', 'Jack']);
  script = [NEED_CAT];
  assert.match(await live.say('No, Jack should do it'), /I'll ask Jack to feed your cat\. Is that right\?$/);
  await live.hangUp();
});

test('praise never marks a task as done, and a finished job is not a promise', async () => {
  const { space, add } = liveSpace();
  const [bob, rosa] = [add('Bob'), add('Rosa')];
  const step = { title: 'Fix the tap', details: '', skill: '', people: [rosa.id], due: null, after: [] };
  spaces.addPlan(space, { title: 'Tap', steps: [step] }, bob, { start: true });
  const task = only(space);
  const finish = { tools: [['finish_task', { task: task.code }]] } satisfies Reply;
  const accept = { tools: [['answer_task', { task: task.code, answer: 'yes' }]] } satisfies Reply;

  const { call: fromBob } = await call(bob.phone);
  script = [finish, { tools: [['hang_up', {}]] }, 'Bye!'];
  await fromBob.say("Perfect, that's all I need, bye");
  assert.equal(task.status, 'asking');
  await fromBob.hangUp();

  const { call: fromRosa } = await call(rosa.phone);
  script = [accept, finish];
  assert.match(await fromRosa.say("I've fixed it"), /is done\. Thank you!/);
  assert.equal(task.status, 'done');
  await fromRosa.hangUp();
});

test('Huddle calls someone about a task, and they can ask for something too', async () => {
  const { space, add } = liveSpace();
  const [bob, rosa] = [add('Bob'), add('Rosa')];
  const step = { title: 'Fix the tap', details: '', skill: '', people: [rosa.id], due: null, after: [] };
  spaces.addPlan(space, { title: 'Tap', steps: [step] }, bob, { start: true });
  const task = only(space);
  const signature = twilio.getExpectedTwilioSignature(TOKEN, 'wss://huddle.test/relay/space', {});
  const live = new Call(new WebSocket(`ws://localhost:${String(port)}/relay/space`, { headers: { 'X-Twilio-Signature': signature } }));
  await once(live.ws, 'open');
  const customParameters = { space: space.info.id, task: task.id, member: rosa.id, greeting: 'Hi Rosa' };
  live.send({ type: 'setup', callSid: 'CA2', from: '+15005550006', to: rosa.phone, customParameters });
  script = [{ tools: [['answer_task', { task: task.code, answer: 'yes' }]] }];
  live.send({ type: 'dtmf', digit: '1' });
  await until(() => task.holder === rosa.id, 'pressing 1 is a yes');
  assert.match(seen[0]?.system ?? '', new RegExp(`You called Rosa to ask about this task: "Fix the tap" \\(task ${String(task.code)}\\)`));
  await live.hangUp();
});

test('someone who was invited hears nothing private, and can join by phone', async () => {
  const { space, add } = liveSpace();
  add('Bob');
  const mia = spaces.addMember(space, person('Mia'));
  const { greeting, call: live } = await call(mia.phone);
  assert.match(greeting, /Alex invited you to "Home".*Do you want to join\?/);
  script = ['Alex can tell you that.', { tools: [['answer_invitation', { answer: 'yes' }]] }, 'Welcome!'];
  await live.say('Who is in it?');
  assert.doesNotMatch(seen[0]?.system ?? '', /Bob/);
  assert.deepEqual(seen[0]?.tools.map((t) => t.name), ['answer_invitation', 'just_talk', 'hang_up']);
  await live.say('OK, yes');
  assert.equal(mia.status, 'joined');
  assert.match(seen.at(-1)?.system ?? '', /Bob/);
  await live.hangUp();
});

test('someone in two spaces chooses one first', async () => {
  const [home, work] = [liveSpace('Home'), liveSpace('Work')];
  const mia = home.add('Mia');
  const same = spaces.addMember(work.space, person('Mia', { phone: mia.phone }));
  spaces.joined(work.space, same, 'text');
  const { greeting, call: live } = await call(mia.phone);
  assert.match(greeting, /Is this about Home or Work\?/);
  script = [{ tools: [['choose_space', { space: 'work' }]] }, 'What do you need?'];
  await live.say('Work');
  assert.deepEqual([spaces.view(work.space, same).onCall, spaces.view(home.space, mia).onCall], [[same.id], []]);
  await live.hangUp();
});

test('if the AI is down, the caller still hears something', async () => {
  const { add } = liveSpace();
  const { call: live } = await call(add('Bob').phone);
  assert.match(await live.say('Hello'), /^Sorry, I missed that/);
  await live.hangUp();
});

test('strangers, faked numbers and unsigned connections never reach the AI', async () => {
  const { add } = liveSpace();
  const bob = add('Bob');
  assert.doesNotMatch(await post('/voice/incoming', { From: '+15559990000' }), /ConversationRelay/);
  const faked = await post('/voice/incoming', { From: bob.phone, StirVerstat: 'TN-Validation-Failed-A' });
  assert.match(faked, /can't confirm your number/);
  assert.doesNotMatch(faked, /ConversationRelay/);
  const [error] = (await once(new WebSocket(`ws://localhost:${String(port)}/relay/space`), 'error')) as [Error];
  assert.match(error.message, /403/);
  const lost = await post('/spaces/call-ended', { From: bob.phone, SessionStatus: 'failed', CallStatus: 'in-progress' });
  assert.match(lost, /I lost you for a second/);
  const again = await post('/spaces/call-ended?again=1', { From: bob.phone, SessionStatus: 'failed', CallStatus: 'in-progress' });
  assert.doesNotMatch(again, /ConversationRelay/, 'it tries again only once');
});

test('a practice call from the page: the owner plays anyone, everyone else only themselves', async () => {
  const owner = accounts.signUp({ name: 'Sam', email: 'sam@example.com', password: 'long enough 1' });
  const helper = accounts.signUp({ name: 'Rosa', email: 'rosa@example.com', password: 'long enough 1' });
  const space = spaces.create(owner, { name: 'P', timeZone: 'UTC', live: false, phone: '' });
  const bob = spaces.addMember(space, person('Bob'));
  const rosa = spaces.addMember(space, person('Rosa'));
  spaces.joined(space, bob, 'practice');
  spaces.joined(space, rosa, 'practice');
  rosa.accountId = helper.id;
  const origin = `http://localhost:${String(port)}`;
  const open = (account: string, as: string, from = origin): WebSocket =>
    new WebSocket(`ws://localhost:${String(port)}/api/spaces/${space.info.id}/call?as=${as}`, {
      headers: { origin: from, cookie: `huddle_session=${accounts.startSession(account)}` },
    });
  const refusal = async (ws: WebSocket): Promise<string> => ((await once(ws, 'error')) as [Error])[0].message;
  assert.match(await refusal(open(owner.id, bob.id, 'https://evil.example')), /403/);
  assert.match(await refusal(open(helper.id, bob.id)), /403/);
  assert.match(await refusal(open('nobody', bob.id)), /401/);

  const live = new Call(open(owner.id, bob.id));
  await until(() => live.replies === 1, 'the greeting');
  assert.equal(live.heard, "Hi Bob, it's Huddle. What do you need?");
  for (const junk of ['{', '{"type":"prompt"}', '{"type":"prompt","voicePrompt":5,"last":true}', '[]']) live.ws.send(junk);
  script = ['**Nothing**\n- yet. 🎉'];
  assert.equal((await live.say('What is going on?')).trim(), 'Nothing yet.', 'the voice never reads symbols');
  const said = spaces.view(space, spaces.owner(space)).messages.filter((m) => m.channel === 'call').map((m) => `${m.from}: ${m.text}`);
  assert.deepEqual(said, ["huddle: Hi Bob, it's Huddle. What do you need?", 'member: What is going on?', 'huddle: Nothing yet.']);
  await live.hangUp();
});
