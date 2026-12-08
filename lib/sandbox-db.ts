import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbCache = new Map<string, DatabaseSync>();
const initializedPaths = new Set<string>();

/**
 * Resolves the SQLite database file path for the scenario sandbox.
 * Tests can override `SCENARIO_DB_PATH` for isolated runs.
 */
export function resolveSandboxDbPath(): string {
  const configured = process.env.SCENARIO_DB_PATH?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), '.scenario-data', '07-event-confirmation.sqlite');
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS events (
      event_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      organizer TEXT NOT NULL,
      location TEXT NOT NULL,
      description TEXT NOT NULL,
      time_zone TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL,
      agenda_json TEXT NOT NULL,
      join_link_policy TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invitations (
      invitation_id TEXT PRIMARY KEY,
      invite_token TEXT NOT NULL UNIQUE,
      event_id TEXT NOT NULL REFERENCES events(event_id),
      attendee_name TEXT NOT NULL,
      attendee_email TEXT NOT NULL,
      join_url TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS session_bindings (
      participant_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      invite_token TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (participant_id, event_id)
    );

    CREATE TABLE IF NOT EXISTS attendee_rsvps (
      invitation_id TEXT NOT NULL REFERENCES invitations(invitation_id),
      event_id TEXT NOT NULL REFERENCES events(event_id),
      response TEXT NOT NULL CHECK (response IN ('pending', 'yes', 'no', 'maybe')),
      attendee_time_zone TEXT,
      last_confirmation_id TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (invitation_id, event_id)
    );

    CREATE TABLE IF NOT EXISTS rsvp_idempotency (
      invitation_id TEXT NOT NULL,
      confirmation_id TEXT NOT NULL,
      response TEXT NOT NULL,
      attendee_time_zone TEXT,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (invitation_id, confirmation_id)
    );
  `);
}

/**
 * Returns a cached SQLite connection for the active `SCENARIO_DB_PATH`.
 */
export function getSandboxDb(): DatabaseSync {
  const dbPath = resolveSandboxDbPath();
  let db = dbCache.get(dbPath);
  if (!db) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new DatabaseSync(dbPath);
    dbCache.set(dbPath, db);
  }
  if (!initializedPaths.has(dbPath)) {
    initializeSchema(db);
    initializedPaths.add(dbPath);
  }
  return db;
}

/**
 * Executes a synchronous SQLite write inside `BEGIN IMMEDIATE` / `COMMIT`
 * with automatic rollback on failure.
 */
export function withSandboxTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getSandboxDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if the transaction is no longer active.
    }
    throw error;
  }
}
