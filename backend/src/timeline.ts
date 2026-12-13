import type { DatabaseSync } from 'node:sqlite';

export type TimelineType = 'call' | 'situation' | 'emergency' | 'ringing' | 'claimed' | 'connected' | 'sms' | 'problem';

/** Records everything that happens, with the time. The dashboard (Day 11) reads this. */
export class Timeline {
  constructor(private readonly db: DatabaseSync) {}

  record(type: TimelineType, text: string, incidentId: string | null = null): void {
    const at = new Date().toISOString();
    console.log(`${type === 'emergency' ? '🚨' : '•'} [${type}] ${text}`);
    this.db
      .prepare('INSERT INTO timeline (at, type, text, incident_id) VALUES (?, ?, ?, ?)')
      .run(at, type, text, incidentId);
  }
}
