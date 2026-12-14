import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import express from 'express';
import type { AiProvider } from './ai/providers/types.js';
import { CareEngine } from './care/engine.js';
import type { Phone } from './care/engine.js';
import { PlanStore } from './care/planStore.js';
import type { Family } from './family/family.js';
import { verifyTwilioSignature } from './middleware/twilioSignature.js';
import type { TwilioPhone } from './phone/twilioPhone.js';
import { attachRelayServer } from './relay/server.js';
import { createApiRouter } from './routes/api.js';
import { createFamilyRouter } from './routes/family.js';
import { createVoiceRouter } from './routes/voice.js';
import { Timeline } from './timeline.js';

/** The built web page. Run `npm run build` in frontend/ to create it. */
export const WEB_PAGE_FOLDER = fileURLToPath(new URL('../../frontend/dist', import.meta.url));

export interface AppOptions {
  family: Family;
  db: DatabaseSync;
  phone: Phone & Pick<TwilioPhone, 'callParent'>;
  /** Talks on the phone: must be fast. */
  provider: AiProvider;
  /** Writes care plans: must be careful. */
  planner: AiProvider;
  accessKey: string | null;
  /** Demo mode only: acts out an emergency with a pretend phone. */
  playDemo?: () => void;
}

export interface App {
  server: Server;
  engine: CareEngine;
  plans: PlanStore;
  timeline: Timeline;
}

export function createApp({ family, db, phone, provider, planner, accessKey, playDemo }: AppOptions): App {
  const timeline = new Timeline(db);
  const plans = new PlanStore(db, family);
  const engine = new CareEngine(family, () => plans.current(), phone, timeline);

  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  const twilioForm = express.urlencoded({ extended: false }); // Twilio webhooks are form-encoded
  app.use('/voice', twilioForm, verifyTwilioSignature, createVoiceRouter({ family, engine, phone, timeline }));
  app.use('/family', twilioForm, verifyTwilioSignature, createFamilyRouter(family, engine));
  app.use('/api', createApiRouter({ playDemo, demo: playDemo !== undefined, family, engine, plans, timeline, planner, accessKey }));
  app.use(express.static(WEB_PAGE_FOLDER));

  const server = createServer(app);
  attachRelayServer(server, { provider, family, engine, timeline });
  return { server, engine, plans, timeline };
}
