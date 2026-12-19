import type { DatabaseSync } from 'node:sqlite';
import type { EventType, Member, Message, SpaceEvent, SpaceInfo, Task, Workflow } from './types.js';

/** One space in memory. Every change is also written to the database. */
export interface Space {
  info: SpaceInfo;
  members: Map<string, Member>;
  tasks: Map<string, Task>;
  workflows: Map<string, Workflow>;
}

type Kind = 'member' | 'task' | 'workflow';

export class SpaceStore {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS space_items (
        space_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY (space_id, kind, id)
      );
      CREATE TABLE IF NOT EXISTS space_events (
        id INTEGER PRIMARY KEY, space_id TEXT NOT NULL, at TEXT NOT NULL, type TEXT NOT NULL,
        text TEXT NOT NULL, task_id TEXT, member_id TEXT
      );
      CREATE INDEX IF NOT EXISTS space_events_by_space ON space_events (space_id, id);
      CREATE TABLE IF NOT EXISTS space_messages (
        id INTEGER PRIMARY KEY, space_id TEXT NOT NULL, member_id TEXT NOT NULL, at TEXT NOT NULL,
        sender TEXT NOT NULL, channel TEXT NOT NULL, text TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS space_messages_by_space ON space_messages (space_id, id);
    `);
  }

  load(): Space[] {
    const spaces = new Map<string, Space>();
    for (const row of this.db.prepare('SELECT data FROM spaces').all()) {
      const info = JSON.parse(String(row.data)) as SpaceInfo;
      spaces.set(info.id, { info, members: new Map(), tasks: new Map(), workflows: new Map() });
    }
    // In the order they were made, so people and tasks keep their places.
    for (const row of this.db.prepare('SELECT space_id, kind, data FROM space_items ORDER BY rowid').all()) {
      const space = spaces.get(String(row.space_id));
      if (!space) continue;
      const data = JSON.parse(String(row.data)) as { id: string };
      if (row.kind === 'member') space.members.set(data.id, data as Member);
      else if (row.kind === 'task') space.tasks.set(data.id, data as Task);
      else space.workflows.set(data.id, data as Workflow);
    }
    return [...spaces.values()];
  }

  saveInfo(info: SpaceInfo): void {
    this.db
      .prepare('INSERT INTO spaces (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data')
      .run(info.id, JSON.stringify(info));
  }

  saveItem(spaceId: string, kind: Kind, item: { id: string }): void {
    this.db
      .prepare(
        'INSERT INTO space_items (space_id, kind, id, data) VALUES (?, ?, ?, ?) ON CONFLICT (space_id, kind, id) DO UPDATE SET data = excluded.data',
      )
      .run(spaceId, kind, item.id, JSON.stringify(item));
  }

  removeItem(spaceId: string, kind: Kind, id: string): void {
    this.db.prepare('DELETE FROM space_items WHERE space_id = ? AND kind = ? AND id = ?').run(spaceId, kind, id);
  }

  removeSpace(id: string): void {
    this.db.prepare('DELETE FROM spaces WHERE id = ?').run(id);
    for (const table of ['space_items', 'space_events', 'space_messages']) {
      this.db.prepare(`DELETE FROM ${table} WHERE space_id = ?`).run(id);
    }
  }

  addEvent(spaceId: string, at: string, type: EventType, text: string, taskId: string | null, memberId: string | null): void {
    this.db
      .prepare('INSERT INTO space_events (space_id, at, type, text, task_id, member_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(spaceId, at, type, text, taskId, memberId);
  }

  events(spaceId: string, limit: number): SpaceEvent[] {
    return this.db
      .prepare('SELECT * FROM space_events WHERE space_id = ? ORDER BY id DESC LIMIT ?')
      .all(spaceId, limit)
      .map((r) => ({
        id: Number(r.id),
        at: String(r.at),
        type: r.type as EventType,
        text: String(r.text),
        taskId: r.task_id === null ? null : String(r.task_id),
        memberId: r.member_id === null ? null : String(r.member_id),
      }));
  }

  addMessage(spaceId: string, message: Omit<Message, 'id'>): void {
    this.db
      .prepare('INSERT INTO space_messages (space_id, member_id, at, sender, channel, text) VALUES (?, ?, ?, ?, ?, ?)')
      .run(spaceId, message.memberId, message.at, message.from, message.channel, message.text);
  }

  messages(spaceId: string, limit: number): Message[] {
    return this.db
      .prepare('SELECT * FROM space_messages WHERE space_id = ? ORDER BY id DESC LIMIT ?')
      .all(spaceId, limit)
      .map((r) => ({
        id: Number(r.id),
        at: String(r.at),
        memberId: String(r.member_id),
        from: r.sender as Message['from'],
        channel: r.channel as Message['channel'],
        text: String(r.text),
      }))
      .reverse();
  }
}
