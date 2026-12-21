import type { AccountStore } from './accounts/accounts.js';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { AiProvider } from './ai/providers/types.js';
import type { CircleHub } from './circles/hub.js';
import { verifyTwilioSignature } from './middleware/twilioSignature.js';
import { attachRelayServer } from './relay/server.js';
import { createApiRouter } from './routes/api.js';
import { createFamilyRouter } from './routes/family.js';
import { createSpacePhoneRouter } from './routes/spacePhone.js';
import { createVoiceRouter } from './routes/voice.js';
import type { SpaceHub } from './spaces/hub.js';
import { Requests } from './spaces/requests.js';

/** The built web page (`npm run build` in the frontend folder), so links in texts open on any phone. */
const WEB_PAGE = fileURLToPath(new URL('../../frontend/dist', import.meta.url));

/** Nobody stays on the phone in silence. After this, Huddle says sorry and offers to try again. */
const CALL_PLAN_WITHIN_MS = 12_000;

export interface AppOptions {
  hub: CircleHub;
  /** Talks on the phone: must be fast. */
  provider: AiProvider;
  /** Writes workflows: must be careful. */
  planner: AiProvider;
  accounts: AccountStore;
  spaces: SpaceHub;
  /** Plans requests in spaces: must be fast. */
  requestPlanner: AiProvider;
  /** The same during a call, where nobody waits longer than a few seconds. */
  callPlanner: AiProvider;
}

/** Twilio's webhooks, the AI's live calls, and the API for the family page. */
export function createApp({ hub, provider, planner, accounts, spaces, requestPlanner, callPlanner }: AppOptions): Server {
  const app = express();
  const requests = new Requests(spaces, requestPlanner);
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  const twilioForm = express.urlencoded({ extended: false }); // Twilio webhooks are form-encoded
  app.use('/voice', twilioForm, verifyTwilioSignature, createVoiceRouter(hub, spaces));
  app.use('/family', twilioForm, verifyTwilioSignature, createFamilyRouter(hub));
  app.use('/spaces', twilioForm, verifyTwilioSignature, createSpacePhoneRouter(spaces, requests));
  app.use('/api', createApiRouter({ hub, planner, accounts, spaces, requests }));
  if (existsSync(WEB_PAGE)) app.use(express.static(WEB_PAGE));

  const server = createServer(app);
  attachRelayServer(server, { provider, hub, accounts, spaceCalls: { hub: spaces, requests: new Requests(spaces, callPlanner, CALL_PLAN_WITHIN_MS), provider } });
  return server;
}
