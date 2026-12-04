import "../test-setup";
import { expect, test } from "bun:test";
import { createCalendar, todaysEvents } from "./calendar";

// Thursday 3 December 2026, noon, in the pinned zone (Asia/Tokyo, UTC+9).
const now = new Date(2026, 11, 3, 12);

const vevent = (lines: string[]) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"];
const calendar = (...events: string[][]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", ...events.flat(), "END:VCALENDAR"].join("\r\n");

const fixture = calendar(
  // Every Wednesday 20:00 in New York, which is Thursday 10:00 in Tokyo (after the November DST change).
  vevent([
    "UID:weekly-ny",
    "DTSTAMP:20261101T000000Z",
    "DTSTART;TZID=America/New_York:20261007T200000",
    "DTEND;TZID=America/New_York:20261007T210000",
    "RRULE:FREQ=WEEKLY;BYDAY=WE",
    "SUMMARY:Weekly with New York",
  ]),
  // Daily 00:00 UTC (09:00 Tokyo), but today's instance is cancelled.
  vevent([
    "UID:daily-exdate",
    "DTSTAMP:20261101T000000Z",
    "DTSTART:20261101T000000Z",
    "DTEND:20261101T003000Z",
    "RRULE:FREQ=DAILY",
    "EXDATE:20261203T000000Z",
    "SUMMARY:Skipped today",
  ]),
  // Daily 02:00 UTC (11:00 Tokyo), with today's instance moved to 05:00 UTC (14:00 Tokyo).
  vevent([
    "UID:daily-moved",
    "DTSTAMP:20261101T000000Z",
    "DTSTART:20261101T020000Z",
    "DTEND:20261101T023000Z",
    "RRULE:FREQ=DAILY",
    "SUMMARY:Standup",
  ]),
  vevent([
    "UID:daily-moved",
    "DTSTAMP:20261101T000000Z",
    "RECURRENCE-ID:20261203T020000Z",
    "DTSTART:20261203T050000Z",
    "DTEND:20261203T053000Z",
    "SUMMARY:Standup (moved)",
  ]),
  vevent(["UID:allday-today", "DTSTAMP:20261101T000000Z", "DTSTART;VALUE=DATE:20261203", "DTEND;VALUE=DATE:20261204", "SUMMARY:Holiday"]),
  vevent(["UID:allday-yesterday", "DTSTAMP:20261101T000000Z", "DTSTART;VALUE=DATE:20261202", "DTEND;VALUE=DATE:20261203", "SUMMARY:Yesterday"]),
  // Thursday 16:00 UTC is Friday 01:00 in Tokyo: tomorrow, not today.
  vevent(["UID:utc-tomorrow", "DTSTAMP:20261101T000000Z", "DTSTART:20261203T160000Z", "DTEND:20261203T170000Z", "SUMMARY:Late UTC call"]),
  // 00:30 to 01:00 Tokyo: already over at noon, but still today's.
  vevent(["UID:early", "DTSTAMP:20261101T000000Z", "DTSTART:20261202T153000Z", "DTEND:20261202T160000Z", "SUMMARY:Early"]),
);

test("tests run in the pinned zone, not UTC", () => {
  expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(-540);
});

test("today's events are local midnight to midnight, with recurrences expanded, in start order", () => {
  const events = todaysEvents(fixture, now);
  expect(events.map((e) => e.title)).toEqual(["Holiday", "Early", "Weekly with New York", "Standup (moved)"]);
  expect(events.map((e) => [new Date(e.start).getHours(), new Date(e.end).getHours()])).toEqual([
    [0, 0],
    [0, 1],
    [10, 11],
    [14, 14],
  ]);
  expect(events[0]).toMatchObject({ allDay: true });
  expect(events[2]).toMatchObject({ allDay: false });
});

test("a multi-day all-day event that began yesterday is still today's", () => {
  const ics = calendar(
    vevent(["UID:trip", "DTSTAMP:20261101T000000Z", "DTSTART;VALUE=DATE:20261202", "DTEND;VALUE=DATE:20261205", "SUMMARY:Trip"]),
  );
  expect(todaysEvents(ics, now).map((e) => e.title)).toEqual(["Trip"]);
});

test("not configured without a link, naming the variable to add", async () => {
  expect(await createCalendar(undefined)(now)).toEqual({ status: "not_configured", variable: "ICS_URL" });
  expect(await createCalendar("  ")(now)).toEqual({ status: "not_configured", variable: "ICS_URL" });
});

test("the link is fetched with GET and today's events come back", async () => {
  const calls: [unknown, RequestInit | undefined][] = [];
  const fakeFetch = (async (url: unknown, init?: RequestInit) => {
    calls.push([url, init]);
    return new Response(fixture);
  }) as unknown as typeof fetch;
  const result = await createCalendar("https://calendar.example.com/secret.ics", fakeFetch)(now);
  expect(calls.map(([url, init]) => [url, init?.method, init?.signal instanceof AbortSignal])).toEqual([
    ["https://calendar.example.com/secret.ics", "GET", true],
  ]);
  expect(result.status === "ok" && result.events.map((e) => e.title)).toEqual([
    "Holiday",
    "Early",
    "Weekly with New York",
    "Standup (moved)",
  ]);
});

test("an error response or a fetch that throws is failed", async () => {
  // A real calendar body, so only the status can make it fail.
  const status500 = (async () => new Response(fixture, { status: 500 })) as unknown as typeof fetch;
  const throws = (async () => {
    throw new Error("connect failed: https://calendar.example.com/secret.ics");
  }) as unknown as typeof fetch;
  expect(await createCalendar("https://calendar.example.com/secret.ics", status500)(now)).toEqual({ status: "failed" });
  expect(await createCalendar("https://calendar.example.com/secret.ics", throws)(now)).toEqual({ status: "failed" });
});

test("a body that isn't a calendar is failed, and an empty calendar is no events", async () => {
  const html = "<html><body>Sign in</body></html>";
  expect(() => todaysEvents(html, now)).toThrow();
  expect(() => todaysEvents("", now)).toThrow();
  const serves = (body: string) => (async () => new Response(body)) as unknown as typeof fetch;
  expect(await createCalendar("https://calendar.example.com/secret.ics", serves(html))(now)).toEqual({ status: "failed" });
  expect(await createCalendar("https://calendar.example.com/secret.ics", serves(calendar()))(now)).toEqual({
    status: "ok",
    events: [],
  });
});

test("a fetch that doesn't answer in time is failed, without waiting for it", async () => {
  // Answers only by rejecting when the request is aborted, like a link that hangs.
  const hangs = ((_url: unknown, init?: RequestInit) =>
    new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as unknown as typeof fetch;
  const started = performance.now();
  expect(await createCalendar("https://calendar.example.com/secret.ics", hangs, 20)(now)).toEqual({ status: "failed" });
  expect(performance.now() - started).toBeLessThan(1000);
});
