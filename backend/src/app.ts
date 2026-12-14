import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import express from 'express';
import type { AiProvider } from './ai/providers/types.js';
import { CareEngine } from './care/engine.js';
import type { Phone } from './care/engine.js';
import { HuddleStore } from './care/huddles.js';
import { PlanStore } from './care/planStore.js';
import { config } from './config.js';
import type { FamilyStore } from './family/familyStore.js';
import { verifyTwilioSignature } from './middleware/twilioSignature.js';
import type { TwilioPhone } from './phone/twilioPhone.js';
import type { Practice } from './practice.js';
import { attachRelayServer } from './relay/server.js';
import { createApiRouter } from './routes/api.js';
import { createFamilyRouter } from './routes/family.js';
import { createVoiceRouter } from './routes/voice.js';
import { Timeline } from './timeline.js';

/** The built web page. Run `npm run build` in frontend/ to create it. */
export const WEB_PAGE_FOLDER = fileURLToPath(new URL('../../frontend/dist', import.meta.url));

export interface AppOptions {
  familyStore: FamilyStore;
  db: DatabaseSync;
  phone: Phone & Pick<TwilioPhone, 'callParent'>;
  /** Talks on the phone: must be fast. */
  provider: AiProvider;
  /** Writes care plans: must be careful. */
  planner: AiProvider;
  accessKey: string | null;
  /** Demo mode only: every phone is played on the page. */
  practice?: Practice;
  /** Demo mode only: acts out an emergency. */
  playDemo?: () => void;
}

export interface App {
  server: Server;
  engine: CareEngine;
  plans: PlanStore;
  timeline: Timeline;
}

export function createApp({ familyStore, db, phone, provider, planner, accessKey, practice, playDemo }: AppOptions): App {
  const { family } = familyStore;
  const timeline = new Timeline(db);
  const huddles = new HuddleStore(db);
  const plans = new PlanStore(db, family);
  const engine = new CareEngine(family, () => plans.current(), phone, timeline, huddles);
  practice?.connect(engine, timeline);

  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  const twilioForm = express.urlencoded({ extended: false }); // Twilio webhooks are form-encoded
  app.use('/voice', twilioForm, verifyTwilioSignature, createVoiceRouter({ family, engine, phone, timeline }));
  app.use('/family', twilioForm, verifyTwilioSignature, createFamilyRouter(family, engine));
  app.use(
    '/api',
    createApiRouter({
      playDemo,
      practice,
      huddles,
      demo: playDemo !== undefined,
      huddleNumber: config.twilio.phoneNumber,
      family,
      familyStore,
      engine,
      plans,
      timeline,
      planner,
      accessKey,
    }),
  );
  app.use(express.static(WEB_PAGE_FOLDER));

  const server = createServer(app);
  attachRelayServer(server, { provider, family, engine, timeline });
  return { server, engine, plans, timeline };
}
