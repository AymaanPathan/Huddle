import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Situation } from '../src/ai/tools.js';
import { SituationSchema } from '../src/ai/tools.js';
import type { AiProvider } from '../src/ai/providers/types.js';
import { CareEngine } from '../src/care/engine.js';
import { pickHelpers } from '../src/care/needs.js';
import { phrases } from '../src/care/phrases.js';
import { defaultPlan, planProblems, withoutContact } from '../src/care/plan.js';
import type { CarePlan, Rule } from '../src/care/plan.js';
import { parentStatus } from '../src/dashboard/overview.js';
import { FamilySchema } from '../src/family/family.js';
import type { Contact, Family } from '../src/family/family.js';
import { Practice } from '../src/practice.js';
import { ALL_AWAKE, family as small, FakePhone, RAHUL_ASLEEP, settle, setup, situation } from './helpers.js';

const family: Family = FamilySchema.parse({
  parent: {
    ...small.parent,
    home: 'Flat 302',
    pharmacy: 'Apollo',
    payment: 'Rahul pays back',
    medicines: [{ name: 'Telma 40', usedFor: 'BP' }],
  },
  contacts: [
    { ...small.contacts[0], skills: ['health'] },
    { ...small.contacts[1], skills: ['money'] },
    { ...small.contacts[2], skills: ['urgent', 'errands'] },
    { id: 'raju', name: 'Raju', relation: 'driver', city: 'Ahmedabad', timeZone: 'Asia/Kolkata', phone: '+915550000005', skills: ['rides', 'errands'] },
  ],
});
const person = (id: string): Contact => {
  const contact = family.contacts.find((c) => c.id === id);
  assert.ok(contact);
  return contact;
};
const medicine = (more: Partial<Situation> = {}): Situation =>
  situation({ category: 'medicine', urgency: 'today', summary: 'Ramesh-ji has run out of BP medicine.', item: 'Telma 40', ...more });
const ask = (trigger: Rule['when']['trigger'], ...order: string[]): Rule => ({
  when: { trigger, times: [], forDays: null },
  check: { days: 'any', person: null, tries: 1, minutesBetweenTries: 10 },
  do: { ring: order.map((id) => ({ contacts: [id], seconds: 30 })), text: [], textUpdateAfterCall: [], ifNoAnswer: 'nothing', say: null },
});
const planWith = (...rules: Rule[]): CarePlan => {
  const plan = defaultPlan(family);
  return { ...plan, rules: [...plan.rules, ...rules] };
};
const ids = (plan: CarePlan, need: Parameters<typeof pickHelpers>[2], at = ALL_AWAKE): string[] =>
  pickHelpers(plan, family, need, at).map((h) => h.contact.id);

test('medicine that has run out becomes a huddle, and the nearest person who runs errands is texted the details', async () => {
  const t = setup({ family });
  const answer = t.engine.report('CAdad', medicine());
  await settle();
  const [huddle] = t.huddles.unfinished();
  assert.deepEqual([huddle?.type, huddle?.item, huddle?.urgency, huddle?.status], ['medicine', 'Telma 40', 'today', 'waiting']);
  assert.deepEqual(t.phone.rung, [], 'nobody is rung for this');
  assert.deepEqual(t.phone.texted, ['mehta'], 'same city comes before another city');
  assert.match(t.phone.texts[0]?.text ?? '', /Telma 40.*Apollo.*Flat 302.*Rahul pays back/);
  assert.match(answer.note, /Mehta-ji.*don't promise/);
  assert.match(answer.say?.hi ?? '', /Mehta-ji को message भेज रही हूँ/);
});

test('the same need is not opened twice, and a missing detail is added to it', async () => {
  const t = setup({ family });
  assert.match(t.engine.report('CAdad', medicine({ item: null })).note, /which medicine/);
  await settle();
  assert.deepEqual(t.phone.texts, [], 'no text until it says which medicine');

  t.engine.report('CAdad', medicine());
  t.engine.report('CAdad', medicine());
  await settle();
  assert.equal(t.huddles.unfinished().length, 1);
  assert.equal(t.phone.texts.length, 1);

  // He calls again tomorrow, and Raju already has it.
  const id = t.huddles.unfinished()[0]?.id ?? '';
  assert.equal(t.engine.take(id, person('raju')), null);
  assert.match(t.engine.report('CAlater', medicine()).note, /taken care of by Raju/);
  t.engine.report('CAlater', medicine({ item: 'Glycomet 500' }));
  assert.equal(t.huddles.unfinished().length, 2, 'another medicine is another huddle');
});

test('the family rule decides who is asked; without one it is skill, then distance; asleep people come last', () => {
  assert.deepEqual(ids(defaultPlan(family), 'ride'), ['raju']);
  assert.deepEqual(ids(defaultPlan(family), 'medicine'), ['mehta', 'raju']);
  assert.deepEqual(ids(defaultPlan(family), 'bill'), ['rahul']);
  assert.equal(ids(defaultPlan(family), 'lonely').length, 4);
  assert.equal(ids(defaultPlan(family), 'lonely', RAHUL_ASLEEP).at(-1), 'rahul');

  const plan = planWith(ask('medicine', 'raju', 'mehta'), ask('bill', 'rahul', 'priya'));
  assert.deepEqual(planProblems(plan, family), []);
  assert.deepEqual(ids(plan, 'medicine'), ['raju', 'mehta']);
  assert.deepEqual(ids(plan, 'bill', RAHUL_ASLEEP), ['priya', 'rahul']);
  assert.match(planProblems(planWith(ask('ride')), family)[0] ?? '', /at least one contact/);
});

test('when the only person in a rule leaves, Huddle goes back to choosing by skill', () => {
  const plan = withoutContact(planWith(ask('ride', 'raju')), 'raju');
  assert.ok(!plan.rules.some((r) => r.when.trigger === 'ride'));
  assert.deepEqual(planProblems(plan, family), []);
});

test('an emergency is a huddle too, and only a person can say it is over', async () => {
  const t = setup({ family });
  t.engine.report('CAdad', situation());
  await settle();
  const id = t.incidentId();
  assert.equal(t.huddles.get(id)?.status, 'finding');
  assert.match(t.engine.finish(id, person('rahul')) ?? '', /calling the family/);
  t.engine.claim(id, 'priya');
  t.engine.join(id);
  assert.deepEqual([t.huddles.get(id)?.status, t.huddles.get(id)?.owner], ['connected', 'priya']);
  t.end('priya', 'completed');
  assert.equal(t.huddles.get(id)?.status, 'taken', 'they talked, but is he fine?');
  assert.equal(t.engine.finish(id, person('priya')), null);
  assert.equal(t.huddles.get(id)?.status, 'done');
  assert.equal(parentStatus(t.log.latest(50), null, false, null, new Date()).kind, 'resolved');
});

test('a restart in the middle of an emergency rings the family again; an old one is texted instead', async () => {
  const t = setup({ family });
  t.engine.report('CAdad', situation());
  t.engine.report('CAdad', medicine());
  await settle();
  const id = t.incidentId();

  const restart = async (minutesLater: number): Promise<FakePhone> => {
    const phone = new FakePhone();
    const at = new Date(ALL_AWAKE.getTime() + minutesLater * 60_000);
    const engine = new CareEngine(family, () => defaultPlan(family), phone, t.log, t.huddles, () => at);
    engine.resume();
    await settle();
    await settle();
    if (phone.rings[0]) {
      assert.equal(phone.rings[0].incidentId, id, 'the same huddle continues');
      assert.equal(engine.claim(id, 'priya'), true);
    }
    return phone;
  };
  assert.equal((await restart(2)).rung.length, 4);
  const late = await restart(30);
  assert.deepEqual(late.rung, []);
  assert.match(late.texts[0]?.text ?? '', /URGENT/);
  assert.equal(t.huddles.get(id)?.status, 'waiting');
  assert.deepEqual((await restart(31)).texts, [], 'only once');
  assert.ok(t.huddles.unfinished().some((h) => h.type === 'medicine'), 'other needs are still there');
  for (const c of family.contacts) t.end(c.id);
});

test('helpers hear their own language', () => {
  const incident = { kind: 'emergency' as const, summary: 'He fell.', summaryHindi: 'वे गिर गए हैं।', startedAt: new Date() };
  assert.match(phrases.question(incident, 'Ramesh-ji', 'hi'), /1 दबाइए/);
  assert.match(phrases.briefing(incident, 'hi'), /वे गिर गए हैं।/);
  assert.match(phrases.briefing(incident, 'en'), /He fell. This was just now/);
});

test('"null" written as a word is nothing, and an emergency is always urgent', () => {
  const parsed = SituationSchema.parse(situation({ item: 'null', due: '', urgency: 'whenever' }));
  assert.deepEqual([parsed.item, parsed.due, parsed.urgency], [null, null, 'urgent']);
});

test('practice mode plays the real flow from the page, even when the AI is down', async (ctx) => {
  const t = setup({ family, onLine: false });
  const provider: AiProvider = { name: 'fake', model: 'fake', complete: () => Promise.reject(new Error('down')) };
  const practice = new Practice(family, provider);
  const engine = new CareEngine(family, () => defaultPlan(family), practice, t.log, t.huddles, () => ALL_AWAKE);
  practice.connect(engine, t.log);
  ctx.mock.timers.enable({ apis: ['setTimeout'] });

  practice.callHuddle();
  await practice.parentSays('मैं गिर गया');
  await settle();
  assert.equal(practice.state().calls.length, 4);
  practice.hangUpHelper('raju');
  practice.press1('priya');
  await settle();
  assert.deepEqual(practice.state().calls.map((c) => [c.contactId, c.state]), [['priya', 'briefing']]);
  ctx.mock.timers.tick(5000);
  assert.equal(practice.state().onCall, false, 'the AI leaves when Priya joins');
  assert.equal(engine.live()?.status, 'connected');
  practice.hangUpHelper('priya');
  assert.equal(engine.live(), null);
});

test('with two medicines for the same thing he is asked which one before anyone is texted', async () => {
  const two = structuredClone(family);
  two.parent.medicines = [
    { name: 'Telma 40', usedFor: 'BP' },
    { name: 'Amlong 5', usedFor: 'BP' },
  ];
  const t = setup({ family: two });
  assert.match(t.engine.report('CAdad', medicine()).say?.hi ?? '', /Telma 40 या Amlong 5/);
  await settle();
  assert.equal(t.phone.texts.length, 0);
  assert.match(t.huddles.unfinished()[0]?.summary ?? '', /Telma 40 or Amlong 5/);
  t.engine.report('CAdad', medicine({ item: 'Amlong 5' }));
  await settle();
  assert.equal(t.phone.texts.length, 1);
  assert.match(t.phone.texts[0]?.text ?? '', /Amlong 5/);
  assert.equal(t.huddles.unfinished().length, 1);
});
