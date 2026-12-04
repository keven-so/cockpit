import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// Every event the app records, named once. The server writes them and `bun run stats` reads them,
// so both import this list instead of typing the strings. Add your product's events here.
export const EVENT_TYPES = ["opened"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

// One SQLite file holds the app's data. Tables are created here, and schema changes
// are additive: add a table or a column, never drop or rename one.
export function openDb(path: string): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    at TEXT NOT NULL
  );`);
  db.exec(`CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    completed_at TEXT
  );`);
  db.exec(`CREATE TABLE IF NOT EXISTS source_cache (
    source TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  );`);
  return db;
}

export function recordEvent(db: Database, type: EventType, at = new Date()): void {
  db.query("INSERT INTO events (type, at) VALUES (?, ?)").run(type, at.toISOString());
}

/** How many events of each type were recorded. Types with none still appear, with 0. */
export function countEvents(db: Database): Record<EventType, number> {
  const counts = Object.fromEntries(EVENT_TYPES.map((t) => [t, 0])) as Record<EventType, number>;
  const rows = db.query("SELECT type, COUNT(*) AS n FROM events GROUP BY type").all() as { type: string; n: number }[];
  for (const row of rows) {
    if ((EVENT_TYPES as readonly string[]).includes(row.type)) counts[row.type as EventType] = row.n;
  }
  return counts;
}

const OPENED: EventType = "opened";

/**
 * The bet's number: how many of the last 7 days (today and the six days before it) had the page
 * opened before 10:00, all in the machine's local time zone. Several opens in one morning count once;
 * opens at or after 10:00 are recorded but not counted.
 */
export function morningsOpened(db: Database, now = new Date()): number {
  // Local midnights built with the date constructor, so the window follows local time across DST.
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  // `at` is stored as toISOString(), so comparing it as text against other ISO strings orders by time.
  const rows = db
    .query("SELECT at FROM events WHERE type = ? AND at >= ? AND at < ?")
    .all(OPENED, start.toISOString(), end.toISOString()) as { at: string }[];
  const mornings = new Set<string>();
  for (const { at } of rows) {
    const d = new Date(at);
    if (d.getHours() < 10) mornings.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
  }
  return mornings.size;
}

// A task is done exactly when it has a completion time, so the two can't disagree.
export type Task = { id: number; text: string; done: boolean; createdAt: string; completedAt: string | null };

type TaskRow = { id: number; text: string; created_at: string; completed_at: string | null };

/** Open tasks first, then completed ones, each in the order they were added. */
export function listTasks(db: Database): Task[] {
  const rows = db
    .query("SELECT id, text, created_at, completed_at FROM tasks ORDER BY completed_at IS NOT NULL, id")
    .all() as TaskRow[];
  return rows.map((r) => ({
    id: r.id,
    text: r.text,
    done: r.completed_at !== null,
    createdAt: r.created_at,
    completedAt: r.completed_at,
  }));
}

/** Adds a task with the trimmed text. Returns null, adding nothing, when the text is empty or spaces only. */
export function addTask(db: Database, text: string, at = new Date()): Task | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const created = at.toISOString();
  const { lastInsertRowid } = db.query("INSERT INTO tasks (text, created_at) VALUES (?, ?)").run(trimmed, created);
  return { id: Number(lastInsertRowid), text: trimmed, done: false, createdAt: created, completedAt: null };
}

/** Ticks or un-ticks a task. Returns false when there is no task with that id. */
export function setTaskDone(db: Database, id: number, done: boolean, at = new Date()): boolean {
  return db.query("UPDATE tasks SET completed_at = ? WHERE id = ?").run(done ? at.toISOString() : null, id).changes > 0;
}

// The outside sources whose last successful response is kept.
export type CachedSource = "calendar";

/** Keeps a source's last successful response, replacing the one before. */
export function saveSourceCache(db: Database, source: CachedSource, body: string, at = new Date()): void {
  db.query(
    "INSERT INTO source_cache (source, body, fetched_at) VALUES (?, ?, ?) ON CONFLICT(source) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at",
  ).run(source, body, at.toISOString());
}

/**
 * A source's last successful response and when it was fetched, or null when there is none.
 * `today` says whether it was fetched on `now`'s local date: one from an earlier day is never today's data.
 */
export function readSourceCache(
  db: Database,
  source: CachedSource,
  now = new Date(),
): { body: string; fetchedAt: string; today: boolean } | null {
  const row = db.query("SELECT body, fetched_at FROM source_cache WHERE source = ?").get(source) as
    | { body: string; fetched_at: string }
    | null;
  if (!row) return null;
  const d = new Date(row.fetched_at);
  const today = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return { body: row.body, fetchedAt: row.fetched_at, today };
}
