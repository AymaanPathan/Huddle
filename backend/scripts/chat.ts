// Talk to the phone AI by typing, before spending money on calls.
// Only needs Claude credentials (ANTHROPIC_API_KEY or `ant auth login`).
//
// Usage: npm run chat
// Type as if you were Dad on the phone, e.g. "bathroom mein gir gaya hoon".
// Type /quit to exit.

import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { CallAgent } from '../src/ai/agent.js';
import { welcomeGreeting } from '../src/ai/prompts.js';
import { demoProfile } from '../src/demo/profile.js';

const effort = (process.env.HUDDLE_AI_EFFORT ?? 'low') as 'low' | 'medium' | 'high';
const model = process.env.HUDDLE_AI_MODEL ?? 'claude-opus-5-5';

const agent = new CallAgent({
  callSid: 'text-chat',
  profile: demoProfile,
  model,
  effort,
  onSituation: (s) => {
    console.log(`\n  ↳ [report_situation] ${s.category} (${s.urgency}): ${s.summary}`);
    console.log(`    state: ${s.parent_state}${s.person_requested ? ` · wants: ${s.person_requested}` : ''}`);
  },
});

console.log(`Huddle text chat (${model}, effort ${effort}). Type /quit to exit.\n`);
console.log(`AI: ${welcomeGreeting(demoProfile)}`);

const rl = createInterface({ input, output });
for (;;) {
  const line = (await rl.question('\nYou (Dad): ')).trim();
  if (line === '/quit') break;
  if (!line) continue;

  const started = Date.now();
  let first = true;
  output.write('AI: ');
  await agent.respond(line, (token) => {
    if (first) {
      first = false;
      output.write(`(${String(Date.now() - started)} ms) `);
    }
    output.write(token);
  });
  output.write('\n');
}
rl.close();
