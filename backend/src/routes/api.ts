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
import type { Contact } from '../family/family.js';
import type { FamilyStore } from '../family/familyStore.js';
import { createCircleRouter } from './circle.js';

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

const PracticeStep = z.discriminatedUnion('do', [
  z.object({ do: z.enum(['call', 'hang_up']) }),
  z.object({ do: z.literal('say'), text: z.string().trim().min(1).max(500) }),
  z.object({ do: z.enum(['press_1', 'helper_hang_up']), contact: z.string() }),
]);

/** Many small changes in a row are sent as one update. */
const GROUP_MS = 80;
/** Also keeps the connection open, and local times and night rules current. */
const REFRESH_MS = 20_000;

export interface ApiDependencies extends DashboardSources {
  planner: AiProvider;
  familyStore: FamilyStore;
  /** Null when no link is needed (the local demo). */
  accessKey: string | null;
  playDemo?: (() => void) | undefined;
}

/** The family's web page: live overview, and writing the care plan. */
export function createApiRouter({ planner, accessKey, playDemo, familyStore, ...sources }: ApiDependencies): Router {
  const { family, engine, plans, timeline, practice } = sources;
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

  const huddleAction = (act: (id: string, contact: Contact) => string | null) => (req: Request<{ id: string }>, res: Response) => {
    const { author } = z.object({ author: z.string() }).catch({ author: '' }).parse(req.body);
    const contact = findContact(family, author);
    const problem = contact ? act(req.params.id, contact) : 'Choose your name first, so everyone knows who it is.';
    if (problem) res.status(409).json({ error: problem });
    else res.json({ ok: true });
  };
  router.post('/huddles/:id/take', huddleAction((id, contact) => engine.take(id, contact)));
  router.post('/huddles/:id/done', huddleAction((id, contact) => engine.finish(id, contact)));

  router.use('/circle', createCircleRouter({ ...sources, familyStore }));

  if (practice) {
    router.post('/practice', (req, res) => {
      const step = PracticeStep.safeParse(req.body);
      if (!step.success) {
        res.status(400).json({ error: 'That is not something to practise.' });
        return;
      }
      const { data } = step;
      if (data.do === 'call') practice.callHuddle();
      if (data.do === 'hang_up') practice.parentHangsUp();
      if (data.do === 'press_1') practice.press1(data.contact);
      if (data.do === 'helper_hang_up') practice.hangUpHelper(data.contact);
      // Replies take a few seconds. They arrive on the page as they happen.
      if (data.do === 'say') void practice.parentSays(data.text);
      res.json({ ok: true });
    });
  }

  if (playDemo) {
    router.post('/demo', (_req, res) => {
      playDemo();
      res.json({ ok: true });
    });
  }

  return router;
}
