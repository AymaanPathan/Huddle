import express, { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AiProvider } from '../ai/providers/types.js';
import { CarePlanSchema, planProblems } from '../care/plan.js';
import { draftPlan } from '../care/planner.js';
import { requireFamily, signIn } from '../dashboard/access.js';
import { buildOverview } from '../dashboard/overview.js';
import type { DashboardSources, DraftResponse } from '../dashboard/types.js';
import { findContact } from '../family/family.js';

const DraftRequest = z.object({
  author: z.string(),
  request: z.string().trim().min(1).max(2000),
  /** The plan on screen, including changes that aren't saved yet. Null to start from nothing. */
  current: CarePlanSchema.nullable(),
});
const SaveRequest = z.object({
  author: z.string(),
  request: z.string().max(10_000),
  plan: CarePlanSchema,
  /** The saved plan these changes started from. */
  basedOn: z.number().int(),
});

/** Many small changes in a row are sent as one update. */
const GROUP_MS = 80;
/** Also keeps the connection open, and local times and night rules current. */
const REFRESH_MS = 20_000;

export interface ApiDependencies extends DashboardSources {
  planner: AiProvider;
  /** Null when no link is needed (the local demo). */
  accessKey: string | null;
  playDemo?: (() => void) | undefined;
}

/** The family's web page: live overview, and writing the care plan. */
export function createApiRouter({ planner, accessKey, playDemo, ...sources }: ApiDependencies): Router {
  const { family, plans, timeline } = sources;
  const router = Router();
  let drafting = false;

  router.use(express.json({ limit: '100kb' }));
  if (accessKey) {
    router.post('/sign-in', signIn(accessKey));
    router.use(requireFamily(accessKey));
  }

  router.get('/overview', (_req, res) => {
    res.json(buildOverview(sources));
  });

  router.get('/live', (_req: Request, res: Response) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const send = (): void => {
      res.write(`data: ${JSON.stringify(buildOverview(sources))}\n\n`);
    };
    let pending: NodeJS.Timeout | null = null;
    const stopListening = timeline.onChange(() => {
      pending ??= setTimeout(() => {
        pending = null;
        send();
      }, GROUP_MS);
    });
    const refresh = setInterval(send, REFRESH_MS);
    res.on('close', () => {
      stopListening();
      clearInterval(refresh);
      if (pending) clearTimeout(pending);
    });
    send();
  });

  router.post('/plan/draft', async (req: Request, res: Response) => {
    const parsed = DraftRequest.safeParse(req.body);
    const author = parsed.success ? findContact(family, parsed.data.author) : undefined;
    if (!parsed.success || !author) {
      res.status(400).json({ error: 'Write what should happen, and choose who is writing.' });
      return;
    }
    if (drafting) {
      res.status(429).json({ error: 'Huddle is still working on the last request. Try again in a moment.' });
      return;
    }
    drafting = true;
    try {
      const draft: DraftResponse = await draftPlan(planner, family, author, parsed.data.current, parsed.data.request);
      res.json(draft);
    } catch (err) {
      console.error('Could not draft a plan:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: "Huddle couldn't turn that into a workflow. Wait a minute, or try shorter sentences." });
    } finally {
      drafting = false;
    }
  });

  router.post('/plan', (req: Request, res: Response) => {
    const parsed = SaveRequest.safeParse(req.body);
    const author = parsed.success ? findContact(family, parsed.data.author) : undefined;
    const problems = parsed.success ? planProblems(parsed.data.plan, family) : ['The plan is not complete.'];
    if (!parsed.success || !author || problems.length > 0) {
      res.status(400).json({ error: problems[0] ?? 'Choose who is writing.' });
      return;
    }
    if ((plans.latest()?.id ?? 0) !== parsed.data.basedOn) {
      res.status(409).json({ error: 'Someone else in the family saved a newer plan. Discard your changes to see it.' });
      return;
    }
    plans.save(parsed.data.plan, author.name, parsed.data.request);
    timeline.record('plan', `${author.name} changed the care plan`, null, { contacts: [author.id] });
    res.json({ ok: true });
  });

  if (playDemo) {
    router.post('/demo', (_req, res) => {
      playDemo();
      res.json({ ok: true });
    });
  }

  return router;
}
