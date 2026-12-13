import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AiProvider, Completion } from '../src/ai/providers/types.js';
import { defaultPlan, describePlan, planProblems, ringPlan } from '../src/care/plan.js';
import { draftPlan } from '../src/care/planner.js';
import { PlanStore } from '../src/care/planStore.js';
import { isWithin } from '../src/care/time.js';
import { openDatabase } from '../src/db.js';
import { family, RAHUL_ASLEEP } from './helpers.js';

const plan = defaultPlan(family);
const author = family.contacts[1];
assert.ok(author);

/** What the AI submits to create the default plan from nothing. */
const changes = { removeRules: [], addRules: plan.rules, removeQuietHours: [], setQuietHours: plan.quietHours, notSupported: [] };

function scripted(inputs: unknown[]): AiProvider & { requests: number } {
  return {
    name: 'fake',
    model: 'fake',
    requests: 0,
    complete(): Promise<Completion> {
      const input = inputs[this.requests++];
      return Promise.resolve({
        refused: false,
        message: { role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'change_care_plan', input }] },
      });
    },
  };
}

test('night ranges work over midnight and in each time zone', () => {
  const night = { from: '23:00', to: '07:00' };
  assert.equal(isWithin(night, 'America/Los_Angeles', RAHUL_ASLEEP), true); // 06:30
  assert.equal(isWithin(night, 'Asia/Kolkata', RAHUL_ASLEEP), false); // 20:00
  assert.equal(isWithin(night, 'UTC', new Date('2027-01-12T23:00:00Z')), true);
  assert.equal(isWithin(night, 'UTC', new Date('2027-01-12T07:00:00Z')), false);
  assert.equal(isWithin(night, 'UTC', new Date('2027-01-12T00:00:00Z')), true);
});

test('a plan without a medical rule uses the emergency rule; an empty plan still rings everyone', () => {
  assert.equal(ringPlan(plan, family, 'medical', RAHUL_ASLEEP).steps.length, 2);
  const steps = ringPlan({ rules: [], quietHours: [] }, family, 'emergency', RAHUL_ASLEEP).steps;
  assert.equal(steps[0]?.contacts.length, 3);
});

test('the default plan is valid and reads as plain sentences', () => {
  assert.deepEqual(planProblems(plan, family), []);
  assert.match(describePlan(plan, family)[0] ?? '', /ring Priya, Rahul and Mehta-ji at the same time for 30s/);
});

test('mistakes by the AI are sent back until the plan is valid', async () => {
  const wrong = { ...changes, setQuietHours: [{ contact: 'suresh', from: '23:00', to: '07:00', emergencies: 'text_only' }] };
  const provider = scripted([{ nonsense: true }, wrong, { ...changes, notSupported: ['Order medicine online'] }]);
  const draft = await draftPlan(provider, family, author, null, 'call everyone');
  assert.equal(provider.requests, 3);
  assert.deepEqual(draft, { plan, notSupported: ['Order medicine online'] });
  await assert.rejects(draftPlan(scripted([wrong, wrong, wrong]), family, author, null, 'x'), /could not turn/);
});

test('adding a reminder keeps the rest of the plan; a rule changes only when it is replaced', async () => {
  const emergency = plan.rules[0];
  assert.ok(emergency);
  const reminder = {
    when: { trigger: 'medicine_reminder' as const, times: ['08:00'], forDays: 10 },
    check: { days: 'any' as const, person: null, tries: 2, minutesBetweenTries: 10 },
    do: { ring: [{ contacts: [], seconds: 30 }], text: [], textUpdateAfterCall: ['priya'], ifNoAnswer: 'nothing' as const, say: 'BP tablet' },
  };
  const add = { removeRules: [], addRules: [reminder], removeQuietHours: ['priya'], setQuietHours: [], notSupported: [] };
  const draft = await draftPlan(scripted([add]), family, author, plan, 'x');
  assert.deepEqual(draft.plan.rules, [emergency, { ...reminder, do: { ...reminder.do, ring: [] } }]);
  assert.deepEqual(draft.plan.quietHours.map((q) => q.contact), ['rahul', 'mehta']);

  // A second emergency rule without removing the first is sent back.
  const provider = scripted([{ ...add, addRules: [emergency] }, { ...add, removeRules: [1], addRules: [emergency] }]);
  assert.equal((await draftPlan(provider, family, author, plan, 'x')).plan.rules.length, 1);
  assert.equal(provider.requests, 2);
});

test('a tool call rejected by the provider is retried; other errors are not hidden', async () => {
  const good = scripted([undefined, changes]);
  const complete = good.complete.bind(good);
  let failures = 0;
  const flaky = (code: string): AiProvider => ({
    ...good,
    complete: (request) => (failures++ === 0 ? Promise.reject(Object.assign(new Error('bad'), { code })) : complete(request)),
  });
  assert.deepEqual((await draftPlan(flaky('tool_use_failed'), family, author, null, 'x')).plan, plan);
  failures = 0;
  await assert.rejects(draftPlan(flaky('invalid_api_key'), family, author, null, 'x'), /bad/);
});

test('the newest saved plan is used, and one that no longer fits falls back to the default', () => {
  const db = openDatabase(':memory:');
  const store = new PlanStore(db, family);
  assert.equal(store.saved(), null);
  store.save({ rules: [], quietHours: [] }, 'Rahul', 'first');
  const textOnly = { ...plan, quietHours: [] };
  store.save(textOnly, 'Rahul', 'second');
  assert.deepEqual(store.current(), textOnly);

  const smaller = { ...family, contacts: family.contacts.slice(0, 1) };
  assert.deepEqual(new PlanStore(db, smaller).current(), defaultPlan(smaller));
});
