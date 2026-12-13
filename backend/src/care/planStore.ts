import type { DatabaseSync } from 'node:sqlite';
import type { Family } from '../family/family.js';
import { CarePlanSchema, defaultPlan, planProblems } from './plan.js';
import type { CarePlan } from './plan.js';

/** Saved care plans. Every confirmed version is kept; the newest one is used. */
export class PlanStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly family: Family,
  ) {}

  save(plan: CarePlan, author: string, sourceText: string): void {
    this.db
      .prepare('INSERT INTO care_plans (created_at, author, source_text, plan) VALUES (?, ?, ?, ?)')
      .run(new Date().toISOString(), author, sourceText, JSON.stringify(plan));
  }

  /** The saved plan, or null if the family hasn't confirmed one yet. */
  saved(): CarePlan | null {
    const row = this.db.prepare('SELECT plan FROM care_plans ORDER BY id DESC LIMIT 1').get();
    if (!row) return null;
    const parsed = CarePlanSchema.safeParse(JSON.parse(String(row.plan)));
    if (parsed.success && planProblems(parsed.data, this.family).length === 0) return parsed.data;
    // e.g. a contact was removed from family.json. An emergency must still ring someone.
    console.error('The saved care plan no longer fits the family. Using the default plan. Run `npm run plan` to fix it.');
    return null;
  }

  current(): CarePlan {
    return this.saved() ?? defaultPlan(this.family);
  }
}
