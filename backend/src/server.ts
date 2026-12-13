import { createServer } from 'node:http';
import express from 'express';
import { createProvider } from './ai/providers/index.js';
import { CareEngine } from './care/engine.js';
import { PlanStore } from './care/planStore.js';
import { config } from './config.js';
import { openDatabase } from './db.js';
import { familyWarnings, loadFamily } from './family/family.js';
import { verifyTwilioSignature } from './middleware/twilioSignature.js';
import { TwilioPhone } from './phone/twilioPhone.js';
import { attachRelayServer } from './relay/server.js';
import { createFamilyRouter } from './routes/family.js';
import { createVoiceRouter } from './routes/voice.js';
import { Timeline } from './timeline.js';

// Everything is created at startup, so a missing key or a mistake in
// family.json fails here and not in the middle of an emergency.
const provider = createProvider();
const family = loadFamily();
const db = openDatabase();
const timeline = new Timeline(db);
const plans = new PlanStore(db, family);
const phone = new TwilioPhone(family);
const engine = new CareEngine(family, () => plans.current(), phone, timeline);

const app = express();
app.use(express.urlencoded({ extended: false })); // Twilio webhooks are form-encoded

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});
app.use('/voice', verifyTwilioSignature, createVoiceRouter({ family, engine, phone, timeline }));
app.use('/family', verifyTwilioSignature, createFamilyRouter(family, engine));

const server = createServer(app);
attachRelayServer(server, { provider, family, engine });

server.listen(config.port, () => {
  console.log(`Huddle backend on http://localhost:${config.port} (Twilio account: ${config.accountLabel})`);
  console.log(`Public URL: ${config.publicUrl}`);
  console.log(`AI: ${provider.name} (${provider.model}), language: ${config.voice.language}`);
  console.log(`Care plan: ${plans.saved() ? 'saved by the family' : 'default, run `npm run plan` to write one'}`);
  for (const warning of familyWarnings(family)) console.warn(`⚠️  ${warning}`);
});
