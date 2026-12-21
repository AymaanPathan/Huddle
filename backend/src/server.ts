import { createProvider } from './ai/providers/index.js';
import { createApp } from './app.js';
import { CircleHub } from './circles/hub.js';
import { config } from './config.js';
import { AccountStore } from './accounts/accounts.js';
import { openDatabase } from './db.js';
import { familyWarnings } from './family/family.js';
import { TwilioPhone } from './phone/twilioPhone.js';
import { createTwilioSpacePhone } from './phone/twilioSpacePhone.js';
import { SpaceHub } from './spaces/hub.js';
import { SpaceStore } from './spaces/store.js';

// Everything is created at startup, so a missing key fails here and not in
// the middle of an emergency.
const provider = createProvider();
const planner = createProvider(undefined, 'medium');
// Plans in spaces: the most careful AI that is still fast goes first.
const planners = [
  ...(process.env.NEMOTRON_LIGHTNING_API_KEY ? ['nemotron-super'] : []),
  ...(process.env.GROQ_API_KEY ? ['groq'] : []),
  ...(process.env.AI_PROVIDER ?? 'groq').split(',').map((n) => n.trim()),
].filter((name, i, all) => all.indexOf(name) === i).join(',');
const requestPlanner = createProvider(planners, 'medium');
const callPlanner = createProvider(planners, 'low');
const db = openDatabase();
const hub = new CircleHub({ db, phoneFor: (id, family) => new TwilioPhone(id, family) });
const imported = hub.importOldFamily();
const accounts = new AccountStore(db);
const spaces = new SpaceHub({ store: new SpaceStore(db), phone: createTwilioSpacePhone(), publicUrl: config.publicUrl, number: config.twilio.phoneNumber });
const server = createApp({ hub, provider, planner, accounts, spaces, requestPlanner, callPlanner });

server.listen(config.port, () => {
  hub.start();
  spaces.start();
  console.log(`Huddle backend on http://localhost:${String(config.port)} (Twilio account: ${config.accountLabel})`);
  console.log(`Public URL: ${config.publicUrl}`);
  console.log(`AI: ${provider.name} (${provider.model}), language: ${config.voice.language}`);
  if (imported) console.log(`Moved data/family.json into the circle "${imported.name}".`);
  console.log(`Circles: ${String(hub.list().length)}`);
  for (const circle of hub.list()) {
    for (const warning of familyWarnings(circle.family)) console.warn(`⚠️  ${circle.name}: ${warning}`);
  }
  console.log(`Accounts: ${String(accounts.count())}`);
  console.log('\nFamily page: run `npm run dev` in the frontend folder, then open http://localhost:5180 and sign up or log in.\n');
});
