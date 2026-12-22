import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { accountOf, requireAccount } from '../accounts/auth.js';
import { isGuest } from '../accounts/accounts.js';
import type { AccountStore } from '../accounts/accounts.js';
import { createDemo } from '../spaces/demo.js';
import { mayFinish, mayManage, SpaceError } from '../spaces/hub.js';
import type { SpaceHub } from '../spaces/hub.js';
import { StepSchema, TimeSchema, WorkflowSchema } from '../spaces/planner.js';
import type { Requests } from '../spaces/requests.js';
import type { Space } from '../spaces/store.js';
import { isTimeZone } from '../spaces/time.js';
import type { Member, Task } from '../spaces/types.js';

const Name = z.string().trim().min(1, 'Add a name.').max(60, 'That name is too long.');
const Phone = z
  .string()
  .transform((s) => s.replace(/[\s().-]/g, ''))
  .pipe(z.union([z.literal(''), z.string().regex(/^\+[1-9]\d{7,14}$/, 'Start the phone number with + and the country code, like +1 415 555 0123.')]));
const Zone = z.string().refine(isTimeZone, 'Choose a time zone.');
const DetailsSchema = z.object({
  name: Name,
  phone: Phone,
  relation: z.string().trim().max(60),
  skills: z.array(z.string().trim().min(1).max(40)).max(20),
  hours: z
    .object({ days: z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day.'), from: TimeSchema, to: TimeSchema })
    .refine((h) => h.from !== h.to, 'The hours start and end at the same time.')
    .nullable(),
  timeZone: Zone,
  allowCalls: z.boolean(),
  minutesAway: z.number().int().min(0).max(1440).nullable().optional(),
});
const PatchSchema = DetailsSchema.partial();
const Words = z.string().trim().min(1, 'Write what needs to happen.').max(2000, 'That is too long. Try fewer sentences.');

/** Many small changes in a row are sent as one update. */
const GROUP_MS = 30;
/** Keeps the connection open, and who is free up to date. */
const REFRESH_MS = 20_000;

type Params = Record<string, string>;

/** Spaces for the web page. Everything answers with the same live view, so the page never has to guess. */
export function createSpacesRouter(hub: SpaceHub, requests: Requests, accounts: AccountStore): Router {
  const router = Router();

  // ── Invitations: the link is the proof, so no login yet ────

  router.get('/invites/:token', (req, res) => {
    const found = hub.findInvite(req.params.token);
    if (found) res.json(hub.inviteView(found));
    else res.status(404).json({ error: 'This invitation has expired or was already used. Ask for a new one.' });
  });
  router.post('/invites/:token/decline', (req, res) => {
    hub.declineByToken(req.params.token);
    res.json({ ok: true });
  });

  router.use(requireAccount(accounts));

  router.post('/invites/:token/join', (req: Request<{ token: string }>, res) => {
    run(res, () => ({ id: hub.joinWithAccount(req.params.token, accountOf(res).id, definedOnly(PatchSchema.parse(req.body))).info.id }));
  });

  // ── Spaces ─────────────────────────────────────────────────

  router.get('/spaces', (_req, res) => {
    res.json(hub.forAccount(accountOf(res).id));
  });

  router.post('/spaces', (req, res) => {
    run(res, () => {
      const input = z.object({ name: Name, timeZone: Zone, live: z.boolean(), phone: Phone.default('') }).parse(req.body);
      noGuests(res, input.live);
      return { id: hub.create(accountOf(res), input).info.id };
    });
  });

  /** A fresh demo each time, in place of this account's last one. */
  router.post('/spaces/demo', (req, res) => {
    run(res, () => {
      const { timeZone } = z.object({ timeZone: Zone }).parse(req.body);
      const account = accountOf(res);
      for (const { id, demo, isOwner } of hub.forAccount(account.id)) {
        const old = demo && isOwner ? hub.get(id) : undefined;
        if (old) hub.remove(old);
      }
      return { id: createDemo(hub, { id: account.id, name: isGuest(account) ? 'Alex' : account.name }, timeZone).info.id };
    });
  });

  const one = Router({ mergeParams: true });
  router.use(
    '/spaces/:space',
    (req: Request<{ space: string }>, res: Response, next: NextFunction) => {
      const space = hub.get(req.params.space);
      const me = space && hub.memberOf(space, accountOf(res).id);
      if (!space || !me) {
        // Someone else's space looks the same as one that doesn't exist.
        res.status(404).json({ error: 'This space was deleted, or you are not in it.' });
        return;
      }
      Object.assign(res.locals, { space, me });
      next();
    },
    one,
  );

  one.get('/', (_req, res) => {
    const { space, me } = here(res);
    res.json(hub.view(space, me));
  });

  one.patch('/', ownerOnly, (req, res) => {
    run(res, () => {
      const { space } = here(res);
      const { name, live, autopilot, autoplay } = z
        .object({ name: Name, live: z.boolean(), autopilot: z.boolean(), autoplay: z.boolean() })
        .partial()
        .parse(req.body);
      if (name !== undefined) hub.rename(space, name);
      if (live !== undefined) {
        noGuests(res, live);
        hub.setLive(space, live);
      }
      if (autopilot !== undefined) hub.setAutopilot(space, autopilot);
      if (autoplay !== undefined) hub.setAutoplay(space, autoplay);
    });
  });

  one.delete('/', ownerOnly, (_req, res) => {
    run(res, () => {
      hub.remove(here(res).space);
    });
  });

  // ── People ─────────────────────────────────────────────────

  one.post('/members', ownerOnly, (req, res) => {
    run(res, () => ({ id: hub.addMember(here(res).space, DetailsSchema.parse(req.body)).id }));
  });

  one.patch('/members/:member', (req: Request<Params>, res) => {
    run(res, () => {
      const { space, me } = here(res);
      const member = memberOf(space, req);
      if (member.id !== me.id) needOwner(space, me);
      hub.updateMember(space, member, definedOnly(PatchSchema.parse(req.body)), accountOf(res).id);
    });
  });

  one.delete('/members/:member', (req: Request<Params>, res) => {
    run(res, () => {
      const { space, me } = here(res);
      const member = memberOf(space, req);
      if (member.id !== me.id) needOwner(space, me);
      hub.removeMember(space, member);
    });
  });

  one.post('/members/:member/invite', ownerOnly, (req: Request<Params>, res) => {
    run(res, () => {
      const { space } = here(res);
      hub.invite(space, memberOf(space, req));
    });
  });

  /** Practice: the owner writes a text as this person. */
  one.post('/members/:member/text', ownerOnly, (req: Request<Params>, res) => {
    run(res, () => {
      const { space } = here(res);
      const result = hub.practiceText(space, memberOf(space, req), z.object({ text: Words }).parse(req.body).text);
      if ('request' in result) void requests.fromText(space, result.member, result.request);
    });
  });

  // ── Requests and tasks ─────────────────────────────────────

  one.post('/requests', async (req, res) => {
    const { space, me } = here(res);
    const parsed = z.object({ text: Words, asWorkflow: z.boolean().default(false) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }
    if (space.members.size < 2) {
      res.status(409).json({ error: 'Add someone to this space first, so Huddle has someone to ask.' });
      return;
    }
    try {
      res.json(await requests.ask(space, me, parsed.data.text, parsed.data.asWorkflow));
    } catch (err) {
      if (err instanceof SpaceError) {
        res.status(409).json({ error: err.message });
        return;
      }
      console.error('Could not plan a request:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'Huddle couldn’t plan that right now. Try again, or add the task by hand.' });
    }
  });

  /** Added by hand: someone already decided who does it, so it starts right away. */
  one.post('/tasks', (req, res) => {
    run(res, () => {
      const { space, me } = here(res);
      const step = StepSchema.parse(req.body);
      return { planId: hub.addPlan(space, { title: step.title, steps: [{ ...step, after: [] }] }, me, { start: true }) };
    });
  });

  one.post('/plans/:plan/start', ownerOnly, (req: Request<Params>, res) => {
    run(res, () => {
      hub.startPlan(here(res).space, req.params.plan ?? '');
    });
  });
  one.delete('/plans/:plan', ownerOnly, (req: Request<Params>, res) => {
    run(res, () => {
      hub.dropPlan(here(res).space, req.params.plan ?? '');
    });
  });

  one.post('/tasks/:task/answer', (req: Request<Params>, res) => {
    run(res, () => {
      const { space, me } = here(res);
      const { answer, as, minutes } = z
        .object({ answer: z.enum(['yes', 'no', 'silence']), as: z.string(), minutes: z.number().int().min(0).max(1440).default(0) })
        .parse(req.body);
      hub.answer(space, taskOf(space, req), actor(space, me, as), answer, '', minutes);
    });
  });
  one.post('/tasks/:task/done', (req: Request<Params>, res) => {
    run(res, () => {
      const { space, me } = here(res);
      const task = taskOf(space, req);
      const { as } = z.object({ as: z.string() }).parse(req.body);
      const by = actor(space, me, as);
      if (!mayFinish(space, task, by)) throw new SpaceError('Only the person doing this, or who asked for it, can mark it as done.');
      hub.finish(space, task, by);
    });
  });
  one.post('/tasks/:task/here', (req: Request<Params>, res) => {
    run(res, () => {
      const { space, me } = here(res);
      const task = taskOf(space, req);
      const { as } = z.object({ as: z.string() }).parse(req.body);
      hub.arrived(space, task, actor(space, me, as));
    });
  });
  one.post('/tasks/:task/ask', (req: Request<Params>, res) => {
    run(res, () => {
      const { space, me } = here(res);
      const task = taskOf(space, req);
      if (!mayManage(space, task, me)) needOwner(space, me);
      const member = space.members.get(z.object({ member: z.string() }).parse(req.body).member);
      if (!member) throw new SpaceError('This person was removed.');
      hub.askPerson(space, task, member);
    });
  });
  one.delete('/tasks/:task', (req: Request<Params>, res) => {
    run(res, () => {
      const { space, me } = here(res);
      const task = taskOf(space, req);
      if (!mayManage(space, task, me)) needOwner(space, me);
      hub.cancel(space, task, me);
    });
  });

  // ── Workflows ──────────────────────────────────────────────

  one.post('/workflows', ownerOnly, (req, res) => {
    run(res, () => ({ id: hub.saveWorkflow(here(res).space, null, WorkflowSchema.parse(req.body)).id }));
  });
  one.put('/workflows/:workflow', ownerOnly, (req: Request<Params>, res) => {
    run(res, () => ({ id: hub.saveWorkflow(here(res).space, req.params.workflow ?? '', WorkflowSchema.parse(req.body)).id }));
  });
  one.patch('/workflows/:workflow', ownerOnly, (req: Request<Params>, res) => {
    run(res, () => {
      hub.setWorkflow(here(res).space, req.params.workflow ?? '', z.object({ enabled: z.boolean() }).parse(req.body).enabled);
    });
  });
  one.delete('/workflows/:workflow', ownerOnly, (req: Request<Params>, res) => {
    run(res, () => {
      hub.deleteWorkflow(here(res).space, req.params.workflow ?? '');
    });
  });
  one.post('/workflows/:workflow/run', ownerOnly, (req: Request<Params>, res) => {
    run(res, () => {
      hub.runWorkflow(here(res).space, req.params.workflow ?? '');
    });
  });

  // ── Live updates: the whole view, so a change shows without asking again ──

  one.get('/live', (_req, res) => {
    const { space, me } = here(res);
    const accountId = accountOf(res).id;
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    let pending: NodeJS.Timeout | null = null;
    const send = (): void => {
      pending = null;
      // Checked each time: they may have been removed.
      if (hub.get(space.info.id) && hub.memberOf(space, accountId)) {
        res.write(`data: ${JSON.stringify(hub.view(space, me))}\n\n`);
        return;
      }
      res.write('event: gone\ndata: {}\n\n');
      res.end();
    };
    const stop = hub.onChange((id) => {
      if (id === space.info.id) pending ??= setTimeout(send, GROUP_MS);
    });
    const refresh = setInterval(send, REFRESH_MS);
    res.on('close', () => {
      stop();
      clearInterval(refresh);
      if (pending) clearTimeout(pending);
    });
    send();
  });

  return router;
}

function here(res: Response): { space: Space; me: Member } {
  return res.locals as { space: Space; me: Member };
}

function ownerOnly(_req: Request<Params>, res: Response, next: NextFunction): void {
  const { space, me } = here(res);
  if (me.accountId === space.info.ownerId) next();
  else res.status(403).json({ error: 'Only the person who made this space can do that.' });
}

function needOwner(space: Space, me: Member): void {
  if (me.accountId !== space.info.ownerId) throw new SpaceError('Only the person who made this space can do that.');
}

function noGuests(res: Response, live: boolean): void {
  if (live && isGuest(accountOf(res))) throw new SpaceError('Create an account first. Guests can only use practice mode.');
}

/** People act for themselves. In practice, the owner can act for everyone. */
function actor(space: Space, me: Member, as: string): Member {
  if (as === me.id) return me;
  if (space.info.live) throw new SpaceError('People answer for themselves in a live space.');
  needOwner(space, me);
  const member = space.members.get(as);
  if (!member) throw new SpaceError('This person was removed.');
  return member;
}

function memberOf(space: Space, req: Request<Params>): Member {
  const member = space.members.get(req.params.member ?? '');
  if (!member) throw new SpaceError('This person was removed.');
  return member;
}

function taskOf(space: Space, req: Request<Params>): Task {
  const task = space.tasks.get(req.params.task ?? '');
  if (!task) throw new SpaceError('This task is gone.');
  return task;
}

type Defined<T> = { [K in keyof T]?: Exclude<T[K], undefined> };
function definedOnly<T extends object>(value: T): Defined<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Defined<T>;
}

/** Runs a change, and turns mistakes into messages people can read. */
function run(res: Response, work: () => unknown): void {
  try {
    res.json(work() ?? { ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) res.status(400).json({ error: err.issues[0]?.message ?? 'Please check the details.' });
    else if (err instanceof SpaceError) res.status(409).json({ error: err.message });
    else throw err;
  }
}
