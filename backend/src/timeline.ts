import type { DatabaseSync } from 'node:sqlite';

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

/** Records everything that happens, with the time, and tells the dashboard about it. */
export class Timeline {
  private readonly listeners = new Set<() => void>();

  constructor(private readonly db: DatabaseSync) {}

  /** Something the page shows has changed, without being worth a line on the timeline. */
  changed(): void {
    for (const listener of this.listeners) listener();
  }

  record(type: TimelineType, text: string, incidentId: string | null = null, data: TimelineData = {}): void {
    console.log(`${type === 'emergency' ? '🚨' : '•'} [${type}] ${text}`);
    this.db
      .prepare('INSERT INTO timeline (at, type, text, incident_id, data) VALUES (?, ?, ?, ?, ?)')
      .run(new Date().toISOString(), type, text, incidentId, JSON.stringify(data));
    this.changed();
  }

  /** Keeps one line of a conversation between the parent and the AI. */
  said(callSid: string, speaker: SpokenLine['speaker'], text: string): void {
    this.db
      .prepare('INSERT INTO conversation (call_sid, at, speaker, text) VALUES (?, ?, ?, ?)')
      .run(callSid, new Date().toISOString(), speaker, text);
    this.changed();
  }

  /** Calls the listener after every change. Returns a function that stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Newest first. */
  latest(limit: number): TimelineEvent[] {
    const rows = this.db.prepare('SELECT * FROM timeline ORDER BY id DESC LIMIT ?').all(limit);
    return rows.map((row) => ({
      id: Number(row.id),
      at: String(row.at),
      type: String(row.type) as TimelineType,
      text: String(row.text),
      incidentId: row.incident_id === null ? null : String(row.incident_id),
      data: row.data ? (JSON.parse(String(row.data)) as TimelineData) : {},
    }));
  }

  /** The end of the conversation, oldest line first. */
  latestLines(limit: number): SpokenLine[] {
    const rows = this.db.prepare('SELECT * FROM conversation ORDER BY id DESC LIMIT ?').all(limit);
    return rows
      .map((row) => ({
        id: Number(row.id),
        callSid: String(row.call_sid),
        at: String(row.at),
        speaker: String(row.speaker) as SpokenLine['speaker'],
        text: String(row.text),
      }))
      .reverse();
  }

  /** When the parent last said something to Huddle. */
  lastHeard(): string | null {
    const row = this.db.prepare("SELECT at FROM conversation WHERE speaker = 'parent' ORDER BY id DESC LIMIT 1").get();
    return row ? String(row.at) : null;
  }
}
