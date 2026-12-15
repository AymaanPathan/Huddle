import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { normalise } from '../family/family.js';
import type { Need } from './needs.js';

export type HuddleType = 'emergency' | 'medical' | 'talk' | 'check_in' | 'reminder' | Need;
export type HuddleUrgency = 'urgent' | 'today' | 'whenever';

/**
 * - finding: phones are ringing
 * - connected: someone is talking to the parent
 * - waiting: nobody has it yet
 * - taken: someone has it, but it isn't finished
 * - done / cancelled: over
 */
export type HuddleStatus = 'finding' | 'connected' | 'waiting' | 'taken' | 'done' | 'cancelled';

/** One thing the parent needs, from the first word until it is done. Its history is on the timeline, under the same id. */
export interface Huddle {
  id: string;
  type: HuddleType;
  urgency: HuddleUrgency;
  summary: string;
  /** For helpers who are spoken to in Hindi. */
  summaryHindi: string;
  /** What exactly, e.g. "Telma 40" or "electricity bill". */
  item: string | null;
  /** When, in the parent's own words, e.g. "today at 11 AM". */
  due: string | null;
  status: HuddleStatus;
  /** Contact id of whoever has it. */
  owner: string | null;
  /** Contact ids who can help, best first. */
  helpers: string[];
  callSid: string | null;
  /** The workflow that ran, or null when Huddle used its built-in rule. */
  workflow: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

export type NewHuddle = Omit<Huddle, 'id' | 'createdAt' | 'updatedAt' | 'workflow'> & { workflow?: Huddle['workflow'] };

/** Every huddle, saved as it changes, so a restart never loses one. */
export class HuddleStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly circleId: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  open(input: NewHuddle): Huddle {
    const at = this.now().toISOString();
    const huddle: Huddle = { workflow: null, ...input, id: randomUUID(), createdAt: at, updatedAt: at };
    this.write(huddle);
    return huddle;
  }

  update(id: string, change: Partial<NewHuddle>): Huddle | null {
    const before = this.get(id);
    if (!before) return null;
    const huddle = { ...before, ...change, updatedAt: this.now().toISOString() };
    this.write(huddle);
    return huddle;
  }

  get(id: string): Huddle | null {
    const row = this.db.prepare('SELECT data FROM huddles WHERE id = ? AND circle_id = ?').get(id, this.circleId);
    return row ? read(row.data) : null;
  }

  /** Newest first. */
  unfinished(): Huddle[] {
    return this.list("SELECT data FROM huddles WHERE circle_id = ? AND status NOT IN ('done', 'cancelled') ORDER BY created_at DESC, rowid DESC");
  }

  /** Every run, newest first. */
  latest(limit: number): Huddle[] {
    return this.list('SELECT data FROM huddles WHERE circle_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?', limit);
  }

  forget(): void {
    this.db.prepare('DELETE FROM huddles WHERE circle_id = ?').run(this.circleId);
  }

  /** The same need, asked for again. Within one call, details may still be missing from either. */
  same(type: HuddleType, item: string | null, callSid: string): Huddle | undefined {
    return this.unfinished().find((h) => {
      if (h.type !== type) return false;
      if (h.callSid === callSid && (h.item === null || item === null)) return true;
      return normalise(h.item ?? '') === normalise(item ?? '');
    });
  }

  private list(sql: string, ...values: (string | number)[]): Huddle[] {
    return this.db
      .prepare(sql)
      .all(this.circleId, ...values)
      .map((row) => read(row.data));
  }

  private write(h: Huddle): void {
    this.db
      .prepare('INSERT OR REPLACE INTO huddles (id, circle_id, created_at, updated_at, status, data) VALUES (?, ?, ?, ?, ?, ?)')
      .run(h.id, this.circleId, h.createdAt, h.updatedAt, h.status, JSON.stringify(h));
  }
}

/** Runs saved before workflows existed have no workflow field. */
function read(data: unknown): Huddle {
  const saved = JSON.parse(String(data)) as Omit<Huddle, 'workflow'> & Partial<Pick<Huddle, 'workflow'>>;
  return { ...saved, workflow: saved.workflow ?? null };
}
