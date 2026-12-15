import { randomUUID } from 'node:crypto';
import { existsSync, renameSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { CareEngine } from '../care/engine.js';
import type { Phone } from '../care/engine.js';
import { HuddleStore } from '../care/huddles.js';
import { CarePlanSchema } from '../care/plan.js';
import { Scheduler } from '../care/scheduler.js';
import type { SchedulerPhone } from '../care/scheduler.js';
import { WorkflowStore } from '../care/workflows.js';
import { emptyFamily, FamilySchema, loadFamily } from '../family/family.js';
import type { Family } from '../family/family.js';
import { FamilyStore } from '../family/familyStore.js';
import { Timeline } from '../timeline.js';

/** Everything one circle needs while Huddle runs. */
export interface Circle {
  id: string;
  name: string;
  /** The account that made it. Null for a circle from before accounts. */
  ownerId: string | null;
  createdAt: string;
  family: Family;
  familyStore: FamilyStore;
  workflows: WorkflowStore;
  timeline: Timeline;
  huddles: HuddleStore;
  engine: CareEngine;
  scheduler: Scheduler;
  phone: CirclePhone;
}

export type CirclePhone = Phone & SchedulerPhone;

export interface HubOptions {
  db: DatabaseSync;
  /** Twilio in production, a fake in tests. */
  phoneFor: (circleId: string, family: Family) => CirclePhone;
  now?: () => Date;
}

/** Every circle, loaded from the database. One Twilio number serves them all. */
export class CircleHub {
  private readonly circles = new Map<string, Circle>();
  private readonly listeners = new Set<(circleId: string) => void>();

  constructor(private readonly options: HubOptions) {
    const rows = options.db.prepare('SELECT * FROM circles ORDER BY created_at, rowid').all();
    for (const row of rows) {
      // A new circle has no parent yet, so its family is not complete. That is fine.
      const saved = JSON.parse(String(row.family)) as Family;
      const parsed = FamilySchema.safeParse(saved);
      const family = parsed.success ? parsed.data : { ...emptyFamily(), ...saved };
      this.load(String(row.id), String(row.name), row.owner_id ? String(row.owner_id) : null, String(row.created_at), family);
    }
  }

  list(): Circle[] {
    return [...this.circles.values()];
  }

  get(id: string): Circle | undefined {
    return this.circles.get(id);
  }

  /** The circles one account owns. */
  ownedBy(accountId: string): Circle[] {
    return this.list().filter((c) => c.ownerId === accountId);
  }

  /** Gives circles from before accounts to the first person who signs up. */
  claimUnowned(accountId: string): number {
    const unowned = this.list().filter((c) => c.ownerId === null);
    for (const circle of unowned) {
      circle.ownerId = accountId;
      this.options.db.prepare('UPDATE circles SET owner_id = ? WHERE id = ?').run(accountId, circle.id);
      this.notify(circle.id);
    }
    return unowned.length;
  }

  /** The circle that looks after whoever owns this phone number. */
  byParentPhone(phone: string): Circle | undefined {
    return phone ? this.list().find((c) => c.family.parent.phone === phone) : undefined;
  }

  create(name: string, ownerId: string | null, family: Family = emptyFamily()): Circle {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.options.db
      .prepare('INSERT INTO circles (id, name, owner_id, created_at, family) VALUES (?, ?, ?, ?, ?)')
      .run(id, name, ownerId, createdAt, JSON.stringify(family));
    const circle = this.load(id, name, ownerId, createdAt, family);
    this.notify(id);
    return circle;
  }

  rename(id: string, name: string): void {
    const circle = this.circles.get(id);
    if (!circle) return;
    circle.name = name;
    this.options.db.prepare('UPDATE circles SET name = ? WHERE id = ?').run(name, id);
    this.notify(id);
  }

  remove(id: string): void {
    const circle = this.circles.get(id);
    if (!circle) return;
    circle.scheduler.stop();
    circle.workflows.forget();
    circle.huddles.forget();
    circle.timeline.forget();
    this.options.db.prepare('DELETE FROM circles WHERE id = ?').run(id);
    this.circles.delete(id);
    this.notify(id);
  }

  /** Something in a circle changed. Returns a function that stops listening. */
  onChange(listener: (circleId: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Starts the timed workflows, and picks up emergencies that were ringing before a restart. */
  start(): () => void {
    for (const circle of this.list()) circle.engine.resume();
    const timer = setInterval(() => {
      for (const circle of this.list()) circle.scheduler.tick();
    }, 15_000);
    return () => {
      clearInterval(timer);
      for (const circle of this.list()) circle.scheduler.stop();
    };
  }

  /**
   * Before circles, one family lived in data/family.json and its plan in
   * care_plans. They become the first circle, so nothing is lost.
   */
  importOldFamily(path = 'data/family.json'): Circle | null {
    if (this.circles.size > 0 || !existsSync(path)) return null;
    const family = loadFamily(path);
    const circle = this.create(family.parent.address ? `${family.parent.address}'s circle` : 'My circle', null, family);
    const { db } = this.options;
    for (const table of ['timeline', 'conversation', 'huddles']) db.prepare(`UPDATE ${table} SET circle_id = ? WHERE circle_id IS NULL`).run(circle.id);
    const hasPlans = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'care_plans'").get();
    const row = hasPlans ? db.prepare('SELECT author, source_text, plan FROM care_plans ORDER BY id DESC LIMIT 1').get() : undefined;
    const plan = row ? CarePlanSchema.safeParse(JSON.parse(String(row.plan))) : null;
    if (row && plan?.success && circle.workflows.problems(plan.data, null).length === 0) {
      circle.workflows.save({ name: 'My first workflow', prompt: String(row.source_text), author: String(row.author), plan: plan.data });
    }
    renameSync(path, `${path}.imported`);
    return circle;
  }

  private load(id: string, name: string, ownerId: string | null, createdAt: string, saved: Family): Circle {
    const { db, phoneFor, now = () => new Date() } = this.options;
    const family = structuredClone(saved);
    const timeline = new Timeline(db, id);
    const huddles = new HuddleStore(db, id, now);
    const workflows = new WorkflowStore(db, id, family, now);
    const phone = phoneFor(id, family);
    const engine = new CareEngine(family, () => workflows.current(), phone, timeline, huddles, now, (trigger) => workflows.workflowFor(trigger));
    const familyStore = new FamilyStore(
      family,
      (next) => {
        db.prepare('UPDATE circles SET family = ? WHERE id = ?').run(JSON.stringify(next), id);
      },
      () => this.list().filter((c) => c.id !== id).map((c) => c.family.parent.phone).filter(Boolean),
    );
    const scheduler = new Scheduler({ family, workflows, engine, timeline, huddles, phone }, now);
    const circle: Circle = { id, name, ownerId, createdAt, family, familyStore, workflows, timeline, huddles, engine, scheduler, phone };
    timeline.onChange(() => {
      this.notify(id);
    });
    this.circles.set(id, circle);
    return circle;
  }

  private notify(circleId: string): void {
    for (const listener of this.listeners) listener(circleId);
  }
}
