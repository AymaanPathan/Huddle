import express, { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { AccountStore } from '../accounts/accounts.js';
import { accountOf, createAuthRouter, requireAccount } from '../accounts/auth.js';
import type { AiProvider } from '../ai/providers/types.js';
import { CarePlanSchema, quietRule } from '../care/plan.js';
import { draftPlan } from '../care/planner.js';
import type { Circle, CircleHub } from '../circles/hub.js';
import { config } from '../config.js';
import type { ActivityView, CircleDetail, CircleSummary, DraftResponse, RunView, SetupState, WorkflowView } from '../dashboard/types.js';
import type { SpaceHub } from '../spaces/hub.js';
import type { Requests } from '../spaces/requests.js';
import { authorOf, change, createPeopleRouter } from './circle.js';
import { createSpacesRouter } from './spaces.js';

const Name = z.string().trim().min(1, 'Give it a name.').max(60, 'That name is too long.');
const DraftRequest = z.object({
  prompt: z.string().trim().min(1, 'Write what should happen.').max(2000, 'That is too long. Try fewer sentences.'),
  workflowId: z.string().nullable().default(null),
});
const SaveRequest = z.object({
  name: Name,
  prompt: z.string().max(10_000),
  plan: CarePlanSchema,
  workflowId: z.string().nullable().default(null),
});

const RUN_LIMIT = 60;
const LOG_LIMIT = 100;
/** Many small changes in a row are sent as one update. */
const GROUP_MS = 80;
/** Keeps the connection open, and local times current. */
const REFRESH_MS = 20_000;

export interface ApiOptions {
  hub: CircleHub;
  /** Writes workflows: must be careful. */
  planner: AiProvider;
  accounts: AccountStore;
  spaces: SpaceHub;
  requests: Requests;
}

type CircleRequest = Request<{ circle: string }>;

/** The family's web page: circles, their people, their workflows, and what happened. */
export function createApiRouter({ hub, planner, accounts, spaces, requests }: ApiOptions): Router {
  const router = Router();
  const drafting = new Set<string>();

  router.use(express.json({ limit: '100kb' }));
  // The very first account gets the circle moved over from before accounts existed.
  router.use(
    '/auth',
    createAuthRouter(accounts, (account) => {
      if (accounts.count() === 1) hub.claimUnowned(account.id);
    }),
  );
  router.use(createSpacesRouter(spaces, requests, accounts));
  router.use(requireAccount(accounts));

  // ── Circles ────────────────────────────────────────────────

  router.get('/circles', (_req, res) => {
    res.json(hub.ownedBy(accountOf(res).id).map(summary));
  });

  router.post('/circles', (req, res) => {
    change(res, () => {
      const { name } = z.object({ name: Name }).parse(req.body);
      return { id: hub.create(name, accountOf(res).id).id };
    });
  });

  const circleRouter = Router({ mergeParams: true });
  router.use('/circles/:circle', (req: CircleRequest, res: Response, next: NextFunction) => {
    // Someone else's circle looks the same as one that doesn't exist.
    if (hub.get(req.params.circle)?.ownerId === accountOf(res).id) next();
    else res.status(404).json({ error: 'This circle was deleted.' });
  }, circleRouter);
  const circleOf = (req: Request): Circle => {
    const circle = hub.get(String((req.params as { circle?: string }).circle));
    if (!circle) throw new Error('circle missing');
    return circle;
  };

  circleRouter.get('/', (req, res) => {
    res.json(detail(circleOf(req)));
  });

  circleRouter.patch('/', (req, res) => {
    change(res, () => {
      const { name } = z.object({ name: Name }).parse(req.body);
      hub.rename(circleOf(req).id, name);
      return { ok: true };
    });
  });

  circleRouter.delete('/', (req, res) => {
    const circle = circleOf(req);
    if (circle.engine.live()) {
      res.status(409).json({ error: 'Huddle is calling this circle right now. Try again when that is over.' });
      return;
    }
    hub.remove(circle.id);
    res.json({ ok: true });
  });

  circleRouter.use(createPeopleRouter(circleOf));

  // ── Workflows ──────────────────────────────────────────────

  circleRouter.get('/workflows', (req, res) => {
    const circle = circleOf(req);
    const runs = circle.huddles.latest(500);
    res.json(
      circle.workflows.list().map((w): WorkflowView => {
        const own = runs.filter((r) => r.workflow?.id === w.id);
        return { ...w, lines: circle.workflows.describe(w.plan), runs: own.length, lastRunAt: own[0]?.createdAt ?? null };
      }),
    );
  });

  circleRouter.post('/workflows/draft', async (req: Request, res: Response) => {
    const circle = circleOf(req);
    const parsed = DraftRequest.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Write what should happen.' });
      return;
    }
    if (circle.family.contacts.length === 0) {
      res.status(409).json({ error: 'Add the people in this circle first, so Huddle knows who can help.' });
      return;
    }
    if (drafting.has(circle.id)) {
      res.status(429).json({ error: 'Huddle is still working on the last one. Try again in a moment.' });
      return;
    }
    const { prompt, workflowId } = parsed.data;
    const editing = workflowId ? circle.workflows.get(workflowId) : undefined;
    drafting.add(circle.id);
    try {
      const draft = await draftPlan(planner, circle.family, authorOf(circle, res), editing?.plan ?? null, prompt);
      const response: DraftResponse = {
        title: editing?.name ?? draft.title,
        plan: draft.plan,
        lines: circle.workflows.describe(draft.plan),
        notSupported: draft.notSupported,
        problems: circle.workflows.problems(draft.plan, editing?.id ?? null),
      };
      res.json(response);
    } catch (err) {
      console.error('Could not draft a workflow:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: "Huddle couldn't turn that into a workflow. Wait a minute, or try shorter sentences." });
    } finally {
      drafting.delete(circle.id);
    }
  });

  circleRouter.post('/workflows', (req, res) => {
    const circle = circleOf(req);
    change(res, () => {
      const { name, prompt, plan, workflowId } = SaveRequest.parse(req.body);
      const editing = workflowId ? circle.workflows.get(workflowId) : undefined;
      const prompts = editing ? `${editing.prompt}\n\n${prompt}` : prompt;
      const saved = circle.workflows.save({ name, prompt: prompts.trim(), author: accountOf(res).name, plan }, workflowId);
      circle.timeline.record('plan', `${accountOf(res).name} ${editing ? 'changed' : 'created'} the workflow “${saved.name}”`);
      return { id: saved.id };
    });
  });

  circleRouter.patch('/workflows/:workflow', (req: Request<{ circle: string; workflow: string }>, res) => {
    const circle = circleOf(req);
    change(res, () => {
      const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
      const workflow = circle.workflows.get(req.params.workflow);
      circle.workflows.setEnabled(req.params.workflow, enabled);
      circle.timeline.record('plan', `${accountOf(res).name} turned ${enabled ? 'on' : 'off'} “${workflow?.name ?? ''}”`);
      return { ok: true };
    });
  });

  circleRouter.delete('/workflows/:workflow', (req: Request<{ circle: string; workflow: string }>, res) => {
    const circle = circleOf(req);
    change(res, () => {
      const workflow = circle.workflows.get(req.params.workflow);
      circle.workflows.remove(req.params.workflow);
      circle.timeline.record('plan', `${accountOf(res).name} deleted the workflow “${workflow?.name ?? ''}”`);
      return { ok: true };
    });
  });

  // ── Activity ───────────────────────────────────────────────

  circleRouter.get('/activity', (req, res) => {
    const { engine, huddles, timeline } = circleOf(req);
    const runs = huddles.latest(RUN_LIMIT).map(
      (run): RunView => ({ ...run, events: timeline.story(run.id), conversation: run.callSid ? timeline.lines(run.callSid) : [] }),
    );
    const view: ActivityView = { live: engine.live(), runs, log: timeline.latest(LOG_LIMIT).filter((e) => e.incidentId === null) };
    res.json(view);
  });

  circleRouter.post('/runs/:run/done', (req: Request<{ circle: string; run: string }>, res) => {
    const circle = circleOf(req);
    const by = authorOf(circle, res) ?? circle.family.contacts[0];
    const problem = by ? circle.engine.finish(req.params.run, by) : 'Add someone to the circle first.';
    if (problem) res.status(409).json({ error: problem });
    else res.json({ ok: true });
  });

  // ── Live updates ───────────────────────────────────────────

  router.get('/live', (_req: Request, res: Response) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const changed = new Set<string>();
    let pending: NodeJS.Timeout | null = null;
    const me = accountOf(res).id;
    const stop = hub.onChange((circleId) => {
      const owner = hub.get(circleId)?.ownerId;
      if (owner !== undefined && owner !== me) return;
      changed.add(circleId);
      pending ??= setTimeout(() => {
        pending = null;
        res.write(`data: ${JSON.stringify({ circles: [...changed] })}\n\n`);
        changed.clear();
      }, GROUP_MS);
    });
    const ping = setInterval(() => res.write(': still here\n\n'), REFRESH_MS);
    res.on('close', () => {
      stop();
      clearInterval(ping);
      if (pending) clearTimeout(pending);
    });
    res.write(`data: ${JSON.stringify({ circles: [] })}\n\n`);
  });

  return router;
}

function setupOf({ family, workflows }: Circle): SetupState {
  return {
    info: family.parent.name !== '' && family.parent.phone !== '',
    people: family.contacts.some((c) => c.phone),
    workflows: workflows.list().some((w) => w.enabled),
  };
}

function summary(circle: Circle): CircleSummary {
  const { family, workflows, engine, huddles } = circle;
  const last = huddles.latest(1)[0];
  return {
    id: circle.id,
    name: circle.name,
    createdAt: circle.createdAt,
    parent: family.parent.name ? { name: family.parent.name, address: family.parent.address, city: family.parent.city } : null,
    people: family.contacts.length,
    workflowsOn: workflows.list().filter((w) => w.enabled).length,
    setup: setupOf(circle),
    live: engine.live(),
    lastRun: last ? { summary: last.summary, at: last.createdAt, status: last.status } : null,
  };
}

function detail(circle: Circle): CircleDetail {
  const { family, workflows, engine } = circle;
  const plan = workflows.current();
  const now = new Date();
  return {
    id: circle.id,
    name: circle.name,
    createdAt: circle.createdAt,
    huddleNumber: config.twilio.phoneNumber,
    parent: { ...family.parent, phone: lastDigits(family.parent.phone) },
    people: family.contacts.map((c) => ({ ...c, phone: lastDigits(c.phone), quietNow: quietRule(plan, c, now) })),
    setup: setupOf(circle),
    live: engine.live(),
  };
}

function lastDigits(phone: string): string | null {
  return phone ? phone.slice(-4) : null;
}
