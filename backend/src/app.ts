import type { AccountStore } from './accounts/accounts.js';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import express from 'express';
import type { AiProvider } from './ai/providers/types.js';
import type { CircleHub } from './circles/hub.js';
import { verifyTwilioSignature } from './middleware/twilioSignature.js';
import { attachRelayServer } from './relay/server.js';
import { createApiRouter } from './routes/api.js';
import { createFamilyRouter } from './routes/family.js';
import { createVoiceRouter } from './routes/voice.js';

export interface AppOptions {
  hub: CircleHub;
  /** Talks on the phone: must be fast. */
  provider: AiProvider;
  /** Writes workflows: must be careful. */
  planner: AiProvider;
  accounts: AccountStore;
}

/** Twilio's webhooks, the AI's live calls, and the API for the family page. */
export function createApp({ hub, provider, planner, accounts }: AppOptions): Server {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  const twilioForm = express.urlencoded({ extended: false }); // Twilio webhooks are form-encoded
  app.use('/voice', twilioForm, verifyTwilioSignature, createVoiceRouter(hub));
  app.use('/family', twilioForm, verifyTwilioSignature, createFamilyRouter(hub));
  app.use('/api', createApiRouter({ hub, planner, accounts }));

  const server = createServer(app);
  attachRelayServer(server, { provider, hub });
  return server;
}
