import { createProvider } from './ai/providers/index.js';
import { createApp } from './app.js';
import { CircleHub } from './circles/hub.js';
import { config } from './config.js';
import { loadAccessKey } from './dashboard/access.js';
import { openDatabase } from './db.js';
import { familyWarnings } from './family/family.js';
import { TwilioPhone } from './phone/twilioPhone.js';

// Everything is created at startup, so a missing key fails here and not in
// the middle of an emergency.
const provider = createProvider();
const planner = createProvider(undefined, 'medium');
const hub = new CircleHub({ db: openDatabase(), phoneFor: (id, family) => new TwilioPhone(id, family) });
const imported = hub.importOldFamily();
const accessKey = loadAccessKey();
const server = createApp({ hub, provider, planner, accessKey });

server.listen(config.port, () => {
  hub.start();
  console.log(`Huddle backend on http://localhost:${String(config.port)} (Twilio account: ${config.accountLabel})`);
  console.log(`Public URL: ${config.publicUrl}`);
  console.log(`AI: ${provider.name} (${provider.model}), language: ${config.voice.language}`);
  if (imported) console.log(`Moved data/family.json into the circle "${imported.name}".`);
  console.log(`Circles: ${String(hub.list().length)}`);
  for (const circle of hub.list()) {
    for (const warning of familyWarnings(circle.family)) console.warn(`⚠️  ${circle.name}: ${warning}`);
  }
  console.log('\nFamily page: start it in the frontend folder with `npm run dev`, then open this private link.');
  console.log(`Share it only with the family: http://localhost:5173/#key=${accessKey}\n`);
});
