import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';

export type TimelineType =
  | 'call'
  | 'situation'
  | 'emergency'
  | 'ringing'
  | 'claimed'
  | 'connected'
  | 'closed'
  | 'unanswered'
  | 'unreachable'
  | 'sms'
  | 'plan'
  | 'family'
  | 'need'
  | 'resolved'
  | 'problem';

/** Details the dashboard needs, so it never has to read them out of the text. */
export interface TimelineData {
  contacts?: string[];
  category?: string;
  summary?: string;
  state?: string;
}

export interface TimelineEvent {
  id: number;
  at: string;
  type: TimelineType;
  text: string;
  incidentId: string | null;
  data: TimelineData;
}

export interface SpokenLine {
  id: number;
  callSid: string;
  at: string;
  speaker: 'parent' | 'huddle';
  text: string;
}

/** Records everything that happens in one circle, with the time, and tells the page about it. */
export class Timeline {
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly db: DatabaseSync,
    private readonly circleId: string,
  ) {}

  /** Something the page shows has changed, without being worth a line on the timeline. */
  changed(): void {
    for (const listener of this.listeners) listener();
  }

  record(type: TimelineType, text: string, incidentId: string | null = null, data: TimelineData = {}): void {
    console.log(`${type === 'emergency' ? '🚨' : '•'} [${type}] ${text}`);
    this.db
      .prepare('INSERT INTO timeline (circle_id, at, type, text, incident_id, data) VALUES (?, ?, ?, ?, ?, ?)')
      .run(this.circleId, new Date().toISOString(), type, text, incidentId, JSON.stringify(data));
    this.changed();
  }

  /** Keeps one line of a conversation between the parent and the AI. */
  said(callSid: string, speaker: SpokenLine['speaker'], text: string): void {
    this.db
      .prepare('INSERT INTO conversation (circle_id, call_sid, at, speaker, text) VALUES (?, ?, ?, ?, ?)')
      .run(this.circleId, callSid, new Date().toISOString(), speaker, text);
    this.changed();
  }

  /** Calls the listener after every change. Returns a function that stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Newest first. */
  latest(limit: number): TimelineEvent[] {
    return this.db.prepare('SELECT * FROM timeline WHERE circle_id = ? ORDER BY id DESC LIMIT ?').all(this.circleId, limit).map(toEvent);
  }

  /** What happened in one run, oldest first. */
  story(incidentId: string): TimelineEvent[] {
    return this.db.prepare('SELECT * FROM timeline WHERE circle_id = ? AND incident_id = ? ORDER BY id').all(this.circleId, incidentId).map(toEvent);
  }

  /** One call's conversation, oldest first. */
  lines(callSid: string): SpokenLine[] {
    return this.db.prepare('SELECT * FROM conversation WHERE circle_id = ? AND call_sid = ? ORDER BY id').all(this.circleId, callSid).map(toLine);
  }

  /** What the AI understood in calls since a moment, newest first. */
  situationsSince(at: string): TimelineEvent[] {
    return this.db
      .prepare("SELECT * FROM timeline WHERE circle_id = ? AND type = 'situation' AND at >= ? ORDER BY id DESC")
      .all(this.circleId, at)
      .map(toEvent);
  }

  /** Removes everything this circle recorded. */
  forget(): void {
    this.db.prepare('DELETE FROM timeline WHERE circle_id = ?').run(this.circleId);
    this.db.prepare('DELETE FROM conversation WHERE circle_id = ?').run(this.circleId);
  }
}

type Row = Record<string, SQLOutputValue>;

const toEvent = (row: Row): TimelineEvent => ({
  id: Number(row.id),
  at: String(row.at),
  type: String(row.type) as TimelineType,
  text: String(row.text),
  incidentId: row.incident_id === null ? null : String(row.incident_id),
  data: row.data ? (JSON.parse(String(row.data)) as TimelineData) : {},
});

const toLine = (row: Row): SpokenLine => ({
  id: Number(row.id),
  callSid: String(row.call_sid),
  at: String(row.at),
  speaker: String(row.speaker) as SpokenLine['speaker'],
  text: String(row.text),
});
