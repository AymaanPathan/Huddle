import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CircleHub } from '../src/circles/hub.js';
import type { Rule } from '../src/care/plan.js';
import { openDatabase } from '../src/db.js';
import { family, FakePhone, settle } from './helpers.js';

/** 9:00 AM in India. */
const NINE = new Date('2027-01-12T03:30:00Z');

function checkIn(ifNoAnswer: Rule['do']['ifNoAnswer'], textUpdateAfterCall: string[] = []): Rule {
  return {
    when: { trigger: 'check_in', times: ['09:00'], forDays: null },
    check: { days: 'any', person: null, tries: 2, minutesBetweenTries: 10 },
    do: { ring: [], text: [], textUpdateAfterCall, ifNoAnswer, say: null },
  };
}

function circleWith(rule: Rule) {
  let now = NINE;
  const phone = new FakePhone();
  const hub = new CircleHub({ db: openDatabase(':memory:'), phoneFor: () => phone, now: () => now });
  const circle = hub.create('c', null, structuredClone(family));
  circle.workflows.save({ name: 'Morning call', prompt: 'Call Papa at 9', author: null, plan: { rules: [rule], quietHours: [] } });
  return { circle, phone, later: (minutes: number) => (now = new Date(NINE.getTime() + minutes * 60_000)) };
}

test('a check-in calls the parent at the time chosen, once, and an answer ends it with an update', async () => {
  const { circle, phone, later } = circleWith(checkIn('start_emergency', ['rahul']));
  circle.scheduler.tick();
  circle.scheduler.tick();
  assert.equal(phone.parentRuns.length, 1, 'once per time');
  const run = phone.parentRuns[0]?.run ?? '';
  assert.match(circle.scheduler.greeting(run, 'hi') ?? '', /हाल पूछने/);

  later(1);
  circle.scheduler.ended(run, 'completed');
  await settle();
  assert.equal(circle.huddles.get(run)?.status, 'done');
  assert.equal(circle.huddles.get(run)?.workflow?.name, 'Morning call');
  assert.deepEqual(phone.texted, ['rahul']);
});

test('no answer twice starts the emergency workflow', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const { circle, phone } = circleWith(checkIn('start_emergency'));
  circle.scheduler.tick();
  const run = phone.parentRuns[0]?.run ?? '';
  circle.scheduler.ended(run, 'no-answer');
  ctx.mock.timers.tick(10 * 60_000);
  assert.equal(phone.parentRuns.length, 2, 'tried again after 10 minutes');
  circle.scheduler.ended(run, 'busy');
  await settle();
  assert.equal(phone.rung.length, 3, 'the family is rung');
  assert.ok(circle.timeline.story(run).some((e) => /didn't answer 2 calls. Starting the emergency workflow/.test(e.text)));
  for (const c of family.contacts) circle.engine.contactCallEnded(phone.rings[0]?.incidentId ?? '', c.id, phone.lastCall(c.id), 'no-answer');
});

test('nothing runs at other times, or for a workflow that is off', () => {
  const { circle, phone, later } = circleWith(checkIn('nothing'));
  later(5);
  circle.scheduler.tick();
  assert.equal(phone.parentRuns.length, 0);
  const [workflow] = circle.workflows.list();
  circle.workflows.setEnabled(workflow?.id ?? '', false);
  later(24 * 60);
  circle.scheduler.tick();
  assert.equal(phone.parentRuns.length, 0);
});
