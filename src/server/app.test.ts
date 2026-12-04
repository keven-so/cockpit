import "../test-setup";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp } from "./app";
import { createCalendar } from "./calendar";
import { countEvents, listTasks, openDb, readSourceCache, recordEvent, saveSourceCache } from "./db";

let dir: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "app-test-"));
  db = openDb(join(dir, "app.db"));
});

afterEach(() => {
  db.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
});

test("health answers ok", async () => {
  const res = await createApp(db).request("/health");
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("ok");
});

test("events are counted by type, with zeros for types not seen", async () => {
  expect(await (await createApp(db).request("/api/events/count")).json()).toEqual({ opened: 0 });
  recordEvent(db, "opened");
  recordEvent(db, "opened");
  expect(await (await createApp(db).request("/api/events/count")).json()).toEqual({ opened: 2 });
});

test("posting an open records an opened event", async () => {
  const res = await createApp(db).request("/api/opens", { method: "POST" });
  expect(res.status).toBe(204);
  expect(countEvents(db).opened).toBe(1);
});

function stats(dataDir: string): string {
  // TZ is passed by name: on Windows, spreading process.env drops the TZ that src/test-setup.ts set,
  // and the script would then disagree with this test about what "today" is.
  const env = { ...process.env, TZ: process.env.TZ, DATA_DIR: dataDir };
  const p = Bun.spawnSync(["bun", join(import.meta.dir, "..", "..", "scripts", "stats.ts")], { env, stdout: "pipe" });
  return p.stdout.toString().trim();
}

test("tests run in the pinned zone, not UTC", () => {
  expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(-540);
});

test("stats prints the bet's two lines, 0/7, with no database at all", () => {
  const empty = mkdtempSync(join(tmpdir(), "stats-test-"));
  try {
    expect(stats(empty)).toBe("mornings_opened_last_7_days: 0/7\nstale_reviews_over_24h: n/a");
    expect(existsSync(join(empty, "app.db"))).toBe(false);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test("stats counts this morning's open", () => {
  const today = new Date();
  recordEvent(db, "opened", new Date(today.getFullYear(), today.getMonth(), today.getDate(), 9, 0));
  db.close(); // the script opens the file itself; afterEach closes the reopened handle
  try {
    expect(stats(dir)).toBe("mornings_opened_last_7_days: 1/7\nstale_reviews_over_24h: n/a");
  } finally {
    db = openDb(join(dir, "app.db"));
  }
});

const json = (method: string, body: unknown) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function add(text: string) {
  return createApp(db).request("/api/tasks", json("POST", { text }));
}

async function tick(id: number, done: boolean) {
  return createApp(db).request(`/api/tasks/${id}`, json("PATCH", { done }));
}

async function texts() {
  const tasks = (await (await createApp(db).request("/api/tasks")).json()) as { text: string }[];
  return tasks.map((t) => t.text);
}

test("an added task is listed open, with its text trimmed", async () => {
  const res = await add("  Write the report  ");
  expect(res.status).toBe(201);
  const tasks = await (await createApp(db).request("/api/tasks")).json();
  expect(tasks).toEqual([
    { id: expect.any(Number), text: "Write the report", done: false, createdAt: expect.any(String), completedAt: null },
  ]);
  expect(await res.json()).toEqual(tasks);
});

test("an empty, spaces-only or missing text is not added", async () => {
  expect((await add("")).status).toBe(400);
  expect((await add("   ")).status).toBe(400);
  expect((await createApp(db).request("/api/tasks", json("POST", {}))).status).toBe(400);
  expect(await texts()).toEqual([]);
});

test("a ticked task moves below the open ones, and un-ticking puts it back", async () => {
  await add("A");
  await add("B");
  await add("C");
  const [a] = listTasks(db);

  const ticked = await tick(a!.id, true);
  expect(ticked.status).toBe(200);
  const afterTick = (await ticked.json()) as { text: string; done: boolean; completedAt: string | null }[];
  expect(afterTick.map((t) => t.text)).toEqual(["B", "C", "A"]);
  expect(afterTick[2]!.done).toBe(true);
  expect(afterTick[2]!.completedAt).toEqual(expect.any(String));

  const unticked = (await (await tick(a!.id, false)).json()) as { text: string; done: boolean; completedAt: string | null }[];
  expect(unticked.map((t) => t.text)).toEqual(["A", "B", "C"]);
  expect(unticked[0]!.done).toBe(false);
  expect(unticked[0]!.completedAt).toBeNull();
});

test("ticking an unknown task is a 404, and a done that isn't true or false is a 400", async () => {
  await add("A");
  const [a] = listTasks(db);
  expect((await tick(a!.id + 1, true)).status).toBe(404);
  expect((await createApp(db).request(`/api/tasks/${a!.id}`, json("PATCH", { done: "yes" }))).status).toBe(400);
  expect(listTasks(db)[0]!.done).toBe(false);
});

test("open and completed tasks survive closing and reopening the database", async () => {
  await add("Open one");
  await add("Done one");
  await tick(listTasks(db)[1]!.id, true);
  const before = listTasks(db);

  db.close();
  db = openDb(join(dir, "app.db")); // afterEach closes this handle before deleting the folder

  expect(await (await createApp(db).request("/api/tasks")).json()).toEqual(before);
  expect(before.map((t) => [t.text, t.done])).toEqual([
    ["Open one", false],
    ["Done one", true],
  ]);
});

test("the calendar without ICS_URL is not configured, naming the variable, and tasks still work", async () => {
  const app = createApp(db);
  const res = await app.request("/api/calendar");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: "not_configured", variable: "ICS_URL" });
  expect((await app.request("/api/tasks")).status).toBe(200);
});

test("the calendar route lists today's events and never sends the link to the page", async () => {
  const d = new Date();
  const ymd = (day: Date) =>
    `${day.getFullYear()}${String(day.getMonth() + 1).padStart(2, "0")}${String(day.getDate()).padStart(2, "0")}`;
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:today",
    "DTSTAMP:20261101T000000Z",
    `DTSTART;VALUE=DATE:${ymd(d)}`,
    `DTEND;VALUE=DATE:${ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))}`,
    "SUMMARY:Today all day",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const fakeFetch = (async () => new Response(ics)) as unknown as typeof fetch;
  const calendar = createCalendar("https://calendar.example.com/secret-xyz.ics", fakeFetch);
  const res = await createApp(db, { calendar }).request("/api/calendar");
  const text = await res.text();
  expect(res.status).toBe(200);
  expect(JSON.parse(text)).toMatchObject({ status: "ok", events: [{ title: "Today all day", allDay: true }] });
  expect(text).not.toContain("secret-xyz");
});

const earlier = [{ title: "Cached standup", start: "2026-12-03T00:00:00.000Z", end: "2026-12-03T00:30:00.000Z", allDay: false }];
const link = "https://calendar.example.com/secret-xyz.ics";
const serves = (res: () => Response) => createCalendar(link, (async () => res()) as unknown as typeof fetch);
const hangs = createCalendar(
  link,
  ((_url: unknown, init?: RequestInit) =>
    new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as unknown as typeof fetch,
  20,
);
const failures = [
  ["an error response", serves(() => new Response("nope", { status: 500 }))],
  ["no answer in time", hangs],
  ["a body that isn't a calendar", serves(() => new Response("<html>Sign in</html>"))],
] as const;

for (const [name, calendar] of failures) {
  test(`on ${name}, the calendar answers today's cached events with when they were fetched`, async () => {
    const d = new Date();
    const fetched = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 1);
    saveSourceCache(db, "calendar", JSON.stringify(earlier), fetched);
    const res = await createApp(db, { calendar }).request("/api/calendar");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", events: earlier, fetchedAt: fetched.toISOString() });
  });
}

test("events cached on an earlier day are not answered as today's; the last success is", async () => {
  const d = new Date();
  const yesterday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12);
  saveSourceCache(db, "calendar", JSON.stringify(earlier), yesterday);
  const res = await createApp(db, { calendar: hangs }).request("/api/calendar");
  expect(await res.json()).toEqual({ status: "failed", lastSuccess: yesterday.toISOString() });
});

test("with nothing cached, a failing calendar answers failed with no last success, and tasks still work", async () => {
  const app = createApp(db, { calendar: failures[0][1] });
  const res = await app.request("/api/calendar");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: "failed", lastSuccess: null });
  expect((await app.request("/api/tasks")).status).toBe(200);
});

test("a successful fetch is cached and answered with when it was fetched", async () => {
  const before = Date.now();
  const calendar = async () => ({ status: "ok" as const, events: earlier });
  const body = (await (await createApp(db, { calendar }).request("/api/calendar")).json()) as { status: string; events: unknown; fetchedAt: string };
  expect(body).toEqual({ status: "ok", events: earlier, fetchedAt: expect.any(String) });
  expect(Date.parse(body.fetchedAt)).toBeGreaterThanOrEqual(before);
  expect(readSourceCache(db, "calendar")).toEqual({ body: JSON.stringify(earlier), fetchedAt: body.fetchedAt, today: true });
});

test("the cached route answers from the cache alone, without fetching the link", async () => {
  let calls = 0;
  const calendar = async () => {
    calls++;
    return { status: "failed" as const };
  };
  const app = createApp(db, { calendar });
  expect(await (await app.request("/api/calendar/cached")).json()).toEqual({ status: "failed", lastSuccess: null });
  const fetched = new Date();
  saveSourceCache(db, "calendar", JSON.stringify(earlier), fetched);
  expect(await (await app.request("/api/calendar/cached")).json()).toEqual({
    status: "ok",
    events: earlier,
    fetchedAt: fetched.toISOString(),
  });
  expect(calls).toBe(0);
});
