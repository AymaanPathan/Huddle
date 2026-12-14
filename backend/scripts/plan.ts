// Write the care plan in plain English. The AI turns it into rules, you check
// them, and nothing is saved until you say yes.
//
// Usage: npm run plan
// Check-ins and medicine reminders are saved, but only start running on Day 10.

import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { createProvider } from '../src/ai/providers/index.js';
import { describePlan } from '../src/care/plan.js';
import { draftPlan } from '../src/care/planner.js';
import { PlanStore } from '../src/care/planStore.js';
import { openDatabase } from '../src/db.js';
import { findContact, loadFamily, nameList } from '../src/family/family.js';
import type { Contact } from '../src/family/family.js';

const family = loadFamily();
const plans = new PlanStore(openDatabase(), family);
// More careful than on a call. On "high", Groq's model can think until its limit and never answer.
const provider = createProvider(undefined, 'medium');
const rl = createInterface({ input, output });

const show = (lines: string[]): void => {
  for (const line of lines) console.log(`  ✅ ${line}`);
};

const saved = plans.saved();
console.log(saved ? '\nCurrent care plan:' : '\nNo care plan saved yet. Until then Huddle uses this default:');
show(describePlan(plans.current(), family));

let author: Contact | undefined;
while (!author) {
  author = findContact(family, await rl.question(`\nWho is writing? (${nameList(family.contacts)}): `));
}

console.log('\nWrite what should happen, in your own words, then press Enter.');
console.log('Example: If Papa falls, call Priya and Mehta-ji together first, then me. If it\'s night for me, just text.');

let draft = saved;
let request = '';
for (;;) {
  const text = (await rl.question('\n> ')).trim();
  if (!text) continue;
  request = request ? `${request}\n${text}` : text;

  console.log('Thinking...');
  try {
    const result = await draftPlan(provider, family, author, draft, text);
    draft = result.plan;
    console.log('\nHere is what I understood. Check that nothing is missing:');
    show(describePlan(result.plan, family));
    for (const part of result.notSupported) console.log(`  ⚠️  Not possible yet: ${part}`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    continue;
  }

  const answer = (await rl.question('\nSave this plan? (y = save, c = change something, n = discard): ')).trim().toLowerCase();
  if (answer === 'y') {
    plans.save(draft, author.name, request);
    console.log('Saved. The running server uses it from now on.');
    break;
  }
  if (answer === 'c') {
    console.log('Say what to change.');
    continue;
  }
  console.log('Nothing was saved.');
  break;
}
rl.close();
