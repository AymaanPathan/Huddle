import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Opens (and creates if needed) the SQLite database. Use ':memory:' in tests. */
export function openDatabase(path = process.env.DATABASE_PATH ?? 'data/huddle.db'): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS circles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      family TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY,
      circle_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      name TEXT NOT NULL,
      prompt TEXT NOT NULL,
      author TEXT,
      enabled INTEGER NOT NULL,
      plan TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS timeline (
      id INTEGER PRIMARY KEY,
      at TEXT NOT NULL,
      type TEXT NOT NULL,
      text TEXT NOT NULL,
      incident_id TEXT,
      data TEXT
    );
    CREATE TABLE IF NOT EXISTS conversation (
      id INTEGER PRIMARY KEY,
      call_sid TEXT NOT NULL,
      at TEXT NOT NULL,
      speaker TEXT NOT NULL,
      text TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS huddles (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      status TEXT NOT NULL,
      data TEXT NOT NULL
    );
  `);
  // Older databases: one family per database, before circles existed.
  addColumn(db, 'timeline', 'data', 'TEXT');
  for (const table of ['timeline', 'conversation', 'huddles']) addColumn(db, table, 'circle_id', 'TEXT');
  // Circles from before accounts have no owner until someone signs up.
  addColumn(db, 'circles', 'owner_id', 'TEXT');
  return db;
}

function addColumn(db: DatabaseSync, table: string, column: string, type: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
