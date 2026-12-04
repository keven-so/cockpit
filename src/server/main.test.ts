import "../test-setup";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// main.ts is where settings become the running app. These start it for real, against a fake
// calendar served from this test, and ask it for today's calendar.

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "main-test-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

// The app's answer to /api/calendar when started with these settings. It runs in a temporary
// folder, so no .env is loaded, and on PORT=0, so it takes a free port and prints it.
async function calendarFromStartedApp(icsUrl: string | undefined): Promise<unknown> {
  const { ICS_URL: _ignored, ...rest } = process.env;
  const env = { ...rest, TZ: process.env.TZ, PORT: "0", DATA_DIR: join(dir, "data"), ...(icsUrl ? { ICS_URL: icsUrl } : {}) };
  const app = Bun.spawn(["bun", join(import.meta.dir, "main.ts")], { cwd: dir, env, stdout: "pipe", stderr: "inherit" });
  try {
    let out = "";
    const decoder = new TextDecoder();
    const reader = app.stdout.getReader();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      out += decoder.decode(chunk.value);
      const url = out.match(/App on (http:\/\/\S+)/)?.[1];
      if (url) return await (await fetch(`${url}/api/calendar`)).json();
    }
    throw new Error(`the app exited without starting: ${out}`);
  } finally {
    app.kill();
    await app.exited; // the app holds the database open, and Windows refuses to delete an open file
  }
}

test("tests run in the pinned zone, not UTC", () => {
  expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(-540);
});

test("the started app reads ICS_URL: today's events with it, the variable to add without it", async () => {
  // A daily event since 2020, so one instance always falls today.
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:daily",
    "DTSTAMP:20200101T000000Z",
    "DTSTART;VALUE=DATE:20200101",
    "DTEND;VALUE=DATE:20200102",
    "RRULE:FREQ=DAILY",
    "SUMMARY:Every day",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const fake = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(ics) });
  try {
    expect(await calendarFromStartedApp(`http://127.0.0.1:${fake.port}/secret.ics`)).toMatchObject({
      status: "ok",
      events: [{ title: "Every day", allDay: true }],
    });
  } finally {
    fake.stop(true);
  }
  expect(await calendarFromStartedApp(undefined)).toEqual({ status: "not_configured", variable: "ICS_URL" });
});
