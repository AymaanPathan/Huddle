import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Opens (and creates if needed) the SQLite database. Use ':memory:' in tests. */
export function openDatabase(path = process.env.DATABASE_PATH ?? 'data/huddle.db'): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS care_plans (
      id INTEGER PRIMARY KEY,
      created_at TEXT NOT NULL,
      author TEXT NOT NULL,
      source_text TEXT NOT NULL,
      plan TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS timeline (
      id INTEGER PRIMARY KEY,
      at TEXT NOT NULL,
      type TEXT NOT NULL,
      text TEXT NOT NULL,
      incident_id TEXT
    );
  `);
  return db;
}
