import { existsSync } from 'node:fs';
import { createProvider } from './ai/providers/index.js';
import { createApp, WEB_PAGE_FOLDER } from './app.js';
import { config } from './config.js';
import { loadAccessKey } from './dashboard/access.js';
import { openDatabase } from './db.js';
import { familyWarnings, loadFamily } from './family/family.js';
import { TwilioPhone } from './phone/twilioPhone.js';

// Everything is created at startup, so a missing key or a mistake in
// family.json fails here and not in the middle of an emergency.
const provider = createProvider();
const family = loadFamily();
const accessKey = loadAccessKey();
const { server, plans } = createApp({
  family,
  db: openDatabase(),
  phone: new TwilioPhone(family),
  provider,
  planner: createProvider(undefined, 'high'),
  accessKey,
});

server.listen(config.port, () => {
  console.log(`Huddle backend on http://localhost:${config.port} (Twilio account: ${config.accountLabel})`);
  console.log(`Public URL: ${config.publicUrl}`);
  console.log(`AI: ${provider.name} (${provider.model}), language: ${config.voice.language}`);
  console.log(`Care plan: ${plans.saved() ? 'saved by the family' : 'default, write one on the family page'}`);
  if (existsSync(WEB_PAGE_FOLDER)) {
    console.log('\nFamily page. These links are private, share them only with the family:');
    console.log(`  This computer:  http://localhost:${config.port}/#key=${accessKey}`);
    console.log(`  From far away:  ${config.publicUrl}/#key=${accessKey}\n`);
  } else {
    console.log('Family page: not built yet. Run `npm install` and `npm run build` in the frontend folder.');
  }
  for (const warning of familyWarnings(family)) console.warn(`⚠️  ${warning}`);
});
