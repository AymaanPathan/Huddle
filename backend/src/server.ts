import { createProvider } from './ai/providers/index.js';
import { createApp } from './app.js';
import { config } from './config.js';
import { loadAccessKey } from './dashboard/access.js';
import { openDatabase } from './db.js';
import { familyWarnings } from './family/family.js';
import { FamilyStore } from './family/familyStore.js';
import { TwilioPhone } from './phone/twilioPhone.js';

// Everything is created at startup, so a missing key or a mistake in
// family.json fails here and not in the middle of an emergency.
const provider = createProvider();
const familyStore = FamilyStore.open();
const { family } = familyStore;
const accessKey = loadAccessKey();
const { server, plans, engine } = createApp({
  familyStore,
  db: openDatabase(),
  phone: new TwilioPhone(family),
  provider,
  planner: createProvider(undefined, 'medium'),
  accessKey,
});

server.listen(config.port, () => {
  engine.resume();
  console.log(`Huddle backend on http://localhost:${config.port} (Twilio account: ${config.accountLabel})`);
  console.log(`Public URL: ${config.publicUrl}`);
  console.log(`AI: ${provider.name} (${provider.model}), language: ${config.voice.language}`);
  console.log(`Care plan: ${plans.saved() ? 'saved by the family' : 'default, write one on the family page'}`);
  console.log('\nFamily page: start it in the frontend folder with `npm run dev`, then open this private link.');
  console.log(`Share it only with the family: http://localhost:5173/#key=${accessKey}\n`);
  for (const warning of familyWarnings(family)) console.warn(`⚠️  ${warning}`);
});
