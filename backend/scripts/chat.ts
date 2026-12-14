// Talk to the phone AI by typing, before spending money on calls.
// Only needs the API key of the AI you use. Nobody is ever called.
//
// Usage: npm run chat             (uses AI_PROVIDER from .env.paid)
//        npm run chat -- nemotron-bolt   (try another one: groq, nemotron-lightning, nemotron-bolt, glm-flash, claude)
// Type as if you were Dad on the phone, e.g. "bathroom mein gir gaya hoon".
// Type /quit to exit.

import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { CallAgent } from '../src/ai/agent.js';
import { welcomeGreeting } from '../src/ai/prompts.js';
import { createProvider } from '../src/ai/providers/index.js';
import { loadFamily } from '../src/family/family.js';

const family = loadFamily('family.example.json');
const greeting = welcomeGreeting(family, 'hi-IN');
const provider = createProvider(process.argv[2]);

const agent = new CallAgent({
  callSid: 'text-chat',
  family,
  isParent: true,
  greeting,
  provider,
  onSituation: (s) => {
    console.log(`\n  ↳ [report_situation] ${s.category} (${s.urgency}): ${s.summary}`);
    console.log(`    state: ${s.parent_state}${s.person_requested ? ` · wants: ${s.person_requested}` : ''}`);
    return { note: 'Recorded. This is a text test, so nobody is being called.' };
  },
  onSwitchLanguage: (language) => {
    console.log(`\n  ↳ [switch_language] ${language}`);
  },
});

console.log(`Huddle text chat (${provider.name}: ${provider.model}). Type /quit to exit.\n`);
console.log(`AI: ${greeting}`);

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
