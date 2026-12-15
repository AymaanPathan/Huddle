import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Family } from '../family/family.js';
import { CarePlanSchema, defaultPlan, describePlan, planProblems, withoutContact } from './plan.js';
import type { CarePlan, Trigger } from './plan.js';

/** One workflow: what the family wrote, and the rules it became. */
export interface Workflow {
  id: string;
  name: string;
  /** The family's own words. */
  prompt: string;
  author: string | null;
  enabled: boolean;
  plan: CarePlan;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowInput {
  name: string;
  prompt: string;
  author: string | null;
  plan: CarePlan;
}

/** A change that would leave the circle's workflows unusable. The message is shown to the family. */
export class WorkflowError extends Error {}

const LABELS: Record<Trigger, string> = {
  emergency: 'a fall or an emergency',
  medical: 'feeling very unwell',
  wants_to_talk: 'asking to talk to someone',
  check_in: 'daily check-in calls',
  medicine_reminder: 'medicine reminders',
  medicine: 'medicine running out',
  ride: 'rides',
  bill: 'bills and money',
  doctor_visit: 'doctor visits',
  errand: 'errands',
  lonely: 'feeling lonely',
};

/**
 * A circle's workflows. Each one is saved on its own and can be turned off;
 * calls follow all the ones that are on, together.
 */
export class WorkflowStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly circleId: string,
    private readonly family: Family,
    private readonly now: () => Date = () => new Date(),
  ) {}

  list(): Workflow[] {
    return this.db
      .prepare('SELECT * FROM workflows WHERE circle_id = ? ORDER BY created_at, rowid')
      .all(this.circleId)
      .map((row) => ({
        id: String(row.id),
        name: String(row.name),
        prompt: String(row.prompt),
        author: row.author === null ? null : String(row.author),
        enabled: Number(row.enabled) === 1,
        plan: CarePlanSchema.parse(JSON.parse(String(row.plan))),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      }));
  }

  get(id: string): Workflow | undefined {
    return this.list().find((w) => w.id === id);
  }

  /** What calls follow right now: every workflow that is on. An emergency always rings someone. */
  current(): CarePlan {
    return withSafetyNet(merge(this.list().filter((w) => w.enabled)), this.family);
  }

  /** Which workflow decides what happens for this kind of call. */
  workflowFor(trigger: Trigger): { id: string; name: string } | null {
    const found = this.list().find((w) => w.enabled && w.plan.rules.some((r) => r.when.trigger === trigger));
    return found ? { id: found.id, name: found.name } : null;
  }

  /** Plain sentences, built from the rules themselves, so the family reads exactly what will run. */
  describe(plan: CarePlan): string[] {
    return describePlan(plan, this.family);
  }

  /** Problems with a workflow, alongside the others that are on. Empty means it can be saved. */
  problems(plan: CarePlan, replacing: string | null): string[] {
    const own = planProblems(plan, this.family);
    if (own.length > 0) return own;
    const others = this.list().filter((w) => w.enabled && w.id !== replacing);
    for (const rule of plan.rules) {
      const { trigger } = rule.when;
      if (trigger === 'check_in' || trigger === 'medicine_reminder') continue;
      const clash = others.find((w) => w.plan.rules.some((r) => r.when.trigger === trigger && overlaps(r.check.days, rule.check.days)));
      if (clash) return [`“${clash.name}” already decides what happens for ${LABELS[trigger]}. Turn it off or change it first.`];
    }
    for (const quiet of plan.quietHours) {
      const clash = others.find((w) => w.plan.quietHours.some((q) => q.contact === quiet.contact));
      if (clash) return [`“${clash.name}” already sets quiet hours for this person. Change them there.`];
    }
    return [];
  }

  save(input: WorkflowInput, id: string | null = null): Workflow {
    const problem = this.problems(input.plan, id)[0];
    if (problem) throw new WorkflowError(problem);
    const at = this.now().toISOString();
    const before = id ? this.get(id) : undefined;
    if (id && !before) throw new WorkflowError('This workflow was deleted.');
    const workflowId = before?.id ?? randomUUID();
    this.db
      .prepare(
        'INSERT OR REPLACE INTO workflows (id, circle_id, created_at, updated_at, name, prompt, author, enabled, plan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(workflowId, this.circleId, before?.createdAt ?? at, at, input.name, input.prompt, input.author, 1, JSON.stringify(input.plan));
    const saved = this.get(workflowId);
    if (!saved) throw new Error('The workflow was not saved');
    return saved;
  }

  setEnabled(id: string, enabled: boolean): void {
    const workflow = this.get(id);
    if (!workflow) throw new WorkflowError('This workflow was deleted.');
    if (enabled) {
      const problem = this.problems(workflow.plan, id)[0];
      if (problem) throw new WorkflowError(problem);
    }
    this.db.prepare('UPDATE workflows SET enabled = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, this.now().toISOString(), id);
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM workflows WHERE id = ? AND circle_id = ?').run(id, this.circleId);
  }

  /** Someone left the circle: nothing calls or texts them any more. Empty workflows go too. */
  removeContact(contactId: string): void {
    for (const workflow of this.list()) {
      const plan = withoutContact(workflow.plan, contactId);
      if (JSON.stringify(plan) === JSON.stringify(workflow.plan)) continue;
      if (plan.rules.length === 0 && plan.quietHours.length === 0) this.remove(workflow.id);
      else this.db.prepare('UPDATE workflows SET plan = ? WHERE id = ?').run(JSON.stringify(plan), workflow.id);
    }
  }

  forget(): void {
    this.db.prepare('DELETE FROM workflows WHERE circle_id = ?').run(this.circleId);
  }
}

function merge(workflows: Workflow[]): CarePlan {
  return {
    rules: workflows.flatMap((w) => w.plan.rules),
    quietHours: workflows.flatMap((w) => w.plan.quietHours),
  };
}

/** Without an emergency workflow, an emergency rings everyone, as the built-in rule does. */
function withSafetyNet(plan: CarePlan, family: Family): CarePlan {
  if (plan.rules.some((r) => r.when.trigger === 'emergency')) return plan;
  const fallback = defaultPlan(family);
  return {
    rules: [...plan.rules, ...fallback.rules],
    quietHours: plan.rules.length === 0 && plan.quietHours.length === 0 ? fallback.quietHours : plan.quietHours,
  };
}

function overlaps(a: string, b: string): boolean {
  return a === 'any' || b === 'any' || a === b;
}
