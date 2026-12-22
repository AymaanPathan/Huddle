import type { AiProvider } from '../ai/providers/types.js';
import { SpaceError } from './hub.js';
import type { SpaceHub } from './hub.js';
import { PLAN_WITHIN_MS, planRequest } from './planner.js';
import type { Space } from './store.js';
import type { Member, Plan, PlanResult } from './types.js';

const HOUR_MS = 60 * 60_000;
/** Each request is an AI call, so nobody can run up the bill. */
const MAX_PER_HOUR = 30;

/** Requests in plain words, from the page or by text. One at a time per space. */
export class Requests {
  private readonly busy = new Set<string>();
  private readonly recent = new Map<string, number[]>();

  constructor(
    private readonly hub: SpaceHub,
    private readonly planner: AiProvider,
    private readonly withinMs = PLAN_WITHIN_MS,
  ) {}

  /** Turns words into a plan, and saves nothing. */
  async plan(space: Space, by: Member, text: string): Promise<Plan> {
    const { id } = space.info;
    const now = Date.now();
    const recent = (this.recent.get(id) ?? []).filter((at) => now - at < HOUR_MS);
    if (recent.length >= MAX_PER_HOUR) throw new SpaceError('That is a lot of requests for one hour. Add tasks by hand, or try again later.');
    if (this.busy.has(id)) throw new SpaceError('Huddle is still working on the last request. Try again in a moment.');
    this.recent.set(id, [...recent, now]);
    this.busy.add(id);
    try {
      return await planRequest(this.planner, this.hub, space, by, text, { withinMs: this.withinMs });
    } finally {
      this.busy.delete(id);
    }
  }

  /** `asWorkflow` gives the plan back to check, and makes no tasks. */
  async ask(space: Space, by: Member, text: string, asWorkflow = false): Promise<PlanResult> {
    const plan = await this.plan(space, by, text);
    const { notSupported } = plan;
    if (plan.steps.length === 0) return { planId: null, workflow: null, notSupported: notSupported.length > 0 ? notSupported : [text] };
    if (plan.repeat || asWorkflow) return { planId: null, workflow: plan, notSupported };
    this.hub.log(space, 'request', `${by.name} asked: ${text}`, null, by.id);
    return { planId: this.hub.addPlan(space, plan, by, { start: space.info.autopilot, ask: text }), workflow: null, notSupported };
  }

  /** The same, from a text message. What happened is texted back. */
  async fromText(space: Space, by: Member, text: string): Promise<void> {
    let reply: string;
    try {
      const { planId, workflow } = await this.ask(space, by, text);
      const tasks = [...space.tasks.values()].filter((t) => t.plan.id === planId).map((t) => t.title);
      const owner = this.hub.owner(space).name;
      if (workflow) reply = 'That repeats, so it has to be saved as a workflow on the Huddle page.';
      else if (tasks.length === 0) reply = "Huddle couldn't find anyone for that. Try to say who should do what.";
      else if (space.info.autopilot) reply = `On it: ${tasks.join(', ')}.`;
      else reply = `Planned: ${tasks.join(', ')}. ${by.accountId === space.info.ownerId ? 'Approve it on the Huddle page.' : `Waiting for ${owner} to approve.`}`;
    } catch (err) {
      if (!(err instanceof SpaceError)) console.error('Could not plan a text request:', err instanceof Error ? err.message : err);
      reply = err instanceof SpaceError ? err.message : "Huddle couldn't plan that right now. Please try again.";
    }
    this.hub.text(space, by, reply);
  }
}
