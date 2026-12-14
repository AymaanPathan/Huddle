import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultPlan } from '../src/care/plan.js';
import type { CarePlan } from '../src/care/plan.js';
import { family, RAHUL_ASLEEP, settle, setup, situation } from './helpers.js';

/** Priya and Mehta-ji together, then Rahul. */
function twoGroups(): CarePlan {
  const plan = defaultPlan(family);
  const rule = plan.rules[0];
  assert.ok(rule);
  rule.do.ring = [
    { contacts: ['priya', 'mehta'], seconds: 30 },
    { contacts: ['rahul'], seconds: 30 },
  ];
  return plan;
}

test('a fall rings everyone together; first to press 1 wins and the rest are hung up and texted', async () => {
  const t = setup();
  const advice = t.engine.report('CAdad', situation());
  assert.match(advice.note, /ringing Priya, Rahul and Mehta-ji/);
  await settle();
  assert.deepEqual(t.phone.rung, ['priya', 'rahul', 'mehta']);

  const id = t.incidentId();
  assert.equal(t.engine.claim(id, 'priya'), true);
  assert.equal(t.engine.claim(id, 'rahul'), false, 'second person is too late');
  assert.equal(t.engine.claim(id, 'priya'), true, 'a repeated webhook is harmless');
  assert.deepEqual(t.phone.hungUp, [t.phone.lastCall('rahul'), t.phone.lastCall('mehta')]);
  assert.deepEqual(t.line.conferences, [], 'not connected until the briefing is heard');

  t.engine.join(id);
  t.engine.join(id);
  await settle();
  assert.deepEqual(t.line.conferences, [id]);
  assert.deepEqual(t.phone.texted, ['rahul', 'mehta']);
  assert.match(t.phone.texts[0]?.text ?? '', /Priya is handling Ramesh-ji's emergency/);
  assert.equal(t.engine.incident(id)?.status, 'connected');

  t.end('priya', 'completed');
  assert.equal(t.engine.incident(id)?.status, 'closed');
});

test('when the first group does not answer, the next group is rung', async () => {
  const t = setup({ plan: twoGroups() });
  t.engine.report('CAdad', situation());
  await settle();
  assert.deepEqual(t.phone.rung, ['priya', 'mehta']);
  t.end('priya', 'busy');
  await settle();
  assert.deepEqual(t.phone.rung, ['priya', 'mehta'], 'Mehta-ji is still ringing');
  t.end('mehta');
  await settle();
  assert.deepEqual(t.phone.rung, ['priya', 'mehta', 'rahul']);
  assert.equal(t.engine.claim(t.incidentId(), 'rahul'), true);
});

test('if signals never arrive, the next group is rung when time runs out', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const t = setup({ plan: twoGroups() });
  t.engine.report('CAdad', situation());
  await settle();
  ctx.mock.timers.tick(75_000);
  await settle();
  assert.deepEqual(t.phone.rung, ['priya', 'mehta', 'rahul']);
  assert.equal(t.phone.hungUp.length, 2);
  // A late signal for a call Huddle ended itself must not skip Rahul.
  const { engine, phone } = t;
  engine.contactCallEnded(t.incidentId(), 'priya', phone.lastCall('priya'), 'completed');
  assert.equal(engine.incident(t.incidentId())?.status, 'ringing');
  t.end('rahul');
});

test('a number that cannot be called does not block the others', async () => {
  const t = setup({ plan: twoGroups() });
  t.phone.failFor.add('priya').add('mehta');
  t.engine.report('CAdad', situation());
  await settle();
  await settle();
  assert.deepEqual(t.phone.rung, ['rahul']);
  t.end('rahul');
});

test('someone asleep is texted first and called only after the others', async () => {
  const t = setup({ at: RAHUL_ASLEEP });
  t.engine.report('CAdad', situation());
  await settle();
  assert.deepEqual(t.phone.rung, ['priya', 'mehta']);
  assert.deepEqual(t.phone.texted, ['rahul']);
  t.end('priya');
  t.end('mehta');
  await settle();
  assert.deepEqual(t.phone.rung, ['priya', 'mehta', 'rahul']);
  t.end('rahul');
});

test('text_only means never called at night', async () => {
  const plan = defaultPlan(family);
  for (const quiet of plan.quietHours) quiet.emergencies = 'text_only';
  const t = setup({ at: RAHUL_ASLEEP, plan });
  t.engine.report('CAdad', situation());
  await settle();
  t.end('priya');
  t.end('mehta');
  await settle();
  assert.deepEqual(t.phone.rung, ['priya', 'mehta']);
});

test('nobody answered: everyone is texted and the parent is told', async () => {
  const t = setup();
  t.engine.report('CAdad', situation());
  await settle();
  for (const id of ['priya', 'rahul', 'mehta']) t.end(id);
  await settle();
  assert.deepEqual(t.phone.texted, ['priya', 'rahul', 'mehta']);
  assert.match(t.phone.texts[0]?.text ?? '', /URGENT.*\+915550000001/);
  assert.match(t.line.said[0] ?? '', /Nobody in the family has answered/);
});

test('if the person in charge hangs up before being connected, ringing starts again', async () => {
  const t = setup();
  t.engine.report('CAdad', situation());
  await settle();
  const id = t.incidentId();
  t.engine.claim(id, 'priya');
  t.end('priya', 'completed');
  await settle();
  assert.equal(t.phone.rung.length, 6);
  assert.equal(t.engine.claim(id, 'mehta'), true);
  t.engine.join(id);
  assert.deepEqual(t.line.conferences, [id]);
});

test('if the parent dropped off, he is called into the conference; if he does not answer, the helper is warned', async () => {
  const t = setup();
  t.engine.report('CAdad', situation());
  await settle();
  const id = t.incidentId();
  t.engine.parentDisconnected('CAdad');
  t.engine.claim(id, 'priya');
  t.engine.join(id);
  await settle();
  assert.deepEqual(t.phone.parentCalls, [id]);
  t.engine.parentDidNotJoin(id);
  await settle();
  assert.equal(t.phone.warnings[0]?.callId, t.phone.lastCall('priya'));
});

test('a missed call with no answer afterwards is treated as an emergency, once', async () => {
  const t = setup({ onLine: false });
  t.engine.parentUnreachable('Ramesh-ji gave a missed call but did not answer.');
  t.engine.parentUnreachable('Ramesh-ji gave a missed call but did not answer.');
  await settle();
  assert.equal(t.phone.rung.length, 3);
  t.engine.claim(t.incidentId(), 'priya');
});

test('reporting the same emergency again updates the briefing without ringing twice', async () => {
  const t = setup();
  t.engine.report('CAdad', situation());
  await settle();
  const advice = t.engine.report('CAdad', situation({ category: 'emergency_medical', summary: 'He has chest pain.' }));
  await settle();
  assert.match(advice.say?.en ?? '', /112/);
  assert.equal(t.phone.rung.length, 3);
  assert.equal(t.engine.incident(t.incidentId())?.summary, 'He has chest pain.');
  t.engine.claim(t.incidentId(), 'priya');
});

test('asking for someone calls only them, and an emergency takes over from that', async () => {
  const t = setup();
  t.engine.report('CAdad', situation({ category: 'wants_to_talk', person_requested: 'rahul' }));
  await settle();
  assert.deepEqual(t.phone.rung, ['rahul']);
  const firstCall = t.phone.lastCall('rahul');
  t.engine.report('CAdad', situation());
  await settle();
  assert.ok(t.phone.hungUp.includes(firstCall));
  assert.equal(t.phone.rung.length, 4);
  t.engine.claim(t.incidentId(), 'priya');
});

test('asking for someone who is asleep texts them; unknown people are refused', async () => {
  const t = setup({ at: RAHUL_ASLEEP });
  assert.match(t.engine.report('CAdad', situation({ category: 'wants_to_talk', person_requested: 'Rahul' })).note, /night/);
  assert.match(t.engine.report('CAdad', situation({ category: 'wants_to_talk', person_requested: 'Suresh' })).note, /not in his contacts/);
  await settle();
  assert.deepEqual(t.phone.rung, []);
  assert.deepEqual(t.phone.texted, ['rahul']);
});

test('with no phone numbers saved, the AI is told nobody can be called', async () => {
  const nobody = { ...family, contacts: family.contacts.map((c) => ({ ...c, phone: '' })) };
  const t = setup({ family: nobody });
  assert.match(t.engine.report('CAdad', situation()).note, /Nobody in the family can be called/);
  await settle();
  assert.deepEqual(t.phone.texts, []);
});

test('chatting calls nobody', async () => {
  const t = setup();
  t.engine.report('CAdad', situation({ category: 'casual_chat' }));
  t.engine.report('CAdad', situation({ category: 'unwell_non_urgent' }));
  await settle();
  assert.deepEqual(t.phone.rung, []);
  assert.equal(t.timeline().length, 2);
});
