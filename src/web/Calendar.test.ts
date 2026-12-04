import "../test-setup";
import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CalendarResult } from "../server/calendar";
import { CalendarView, EventList, loadCalendar } from "./Calendar";

test("tests run in the pinned zone, not UTC", () => {
  expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(-540);
});

test("events that have ended stay in the list, greyed; the rest are not", () => {
  const now = new Date("2026-12-03T03:00:00Z");
  const events = [
    { title: "Ended", start: "2026-12-03T01:00:00Z", end: "2026-12-03T02:00:00Z", allDay: false },
    { title: "Ends now", start: "2026-12-03T02:00:00Z", end: "2026-12-03T03:00:00Z", allDay: false },
    { title: "Running", start: "2026-12-03T02:30:00Z", end: "2026-12-03T04:00:00Z", allDay: false },
  ];
  const rows = renderToStaticMarkup(createElement(EventList, { events, now })).split("<li").slice(1);
  expect(rows.map((row) => [events.find((e) => row.includes(`>${e.title}<`))?.title, row.includes("color:#888")])).toEqual([
    ["Ended", true],
    ["Ends now", true],
    ["Running", false],
  ]);
});

const view = (result: Parameters<typeof CalendarView>[0]["result"]) => renderToStaticMarkup(createElement(CalendarView, { result }));

test("events show when they were fetched", () => {
  const html = view({ status: "ok", events: [], fetchedAt: "2026-12-03T00:05:00Z" });
  expect(html).toContain("Nothing on the calendar today.");
  expect(html).toContain("Fetched at 09:05"); // 00:05 UTC in Tokyo
});

test("a failure says the calendar couldn't be loaded and when it last loaded", () => {
  const html = view({ status: "failed", lastSuccess: "2026-12-02T03:00:00Z" });
  expect(html).toContain('role="alert"');
  expect(html).toContain("load the calendar.");
  expect(html).toMatch(/Last loaded [^<]*Dec 2[^<]*12:00/); // 03:00 UTC on 2 December, in Tokyo
});

test("a failure with no earlier success shows only the message", () => {
  const html = view({ status: "failed", lastSuccess: null });
  expect(html).toContain("load the calendar.");
  expect(html).not.toContain("Last loaded");
});

// A fake fetch whose answers are released by the test, one path at a time, in any order.
function controlledFetch() {
  const pending = new Map<string, (body: CalendarResult) => void>();
  const fetchFn = ((path: string) =>
    new Promise<Response>((resolve) => pending.set(path, (body) => resolve(Response.json(body))))) as unknown as typeof fetch;
  const answer = async (path: string, body: CalendarResult) => {
    pending.get(path)!(body);
    await new Promise((r) => setTimeout(r, 0));
  };
  return { fetchFn, answer };
}

const cachedOk: CalendarResult = { status: "ok", events: [], fetchedAt: "2026-12-03T00:05:00Z" };
const freshOk: CalendarResult = { status: "ok", events: [], fetchedAt: "2026-12-03T03:00:00Z" };

test("the cached events show first, then the fresh answer replaces them", async () => {
  const { fetchFn, answer } = controlledFetch();
  const shown: CalendarResult[] = [];
  const done = loadCalendar(fetchFn, (r) => shown.push(r));
  await answer("/api/calendar/cached", cachedOk);
  expect(shown).toEqual([cachedOk]);
  await answer("/api/calendar", freshOk);
  await done;
  expect(shown).toEqual([cachedOk, freshOk]);
});

test("a cached answer that arrives after the fresh one is not shown", async () => {
  const { fetchFn, answer } = controlledFetch();
  const shown: CalendarResult[] = [];
  const done = loadCalendar(fetchFn, (r) => shown.push(r));
  await answer("/api/calendar", freshOk);
  await answer("/api/calendar/cached", cachedOk);
  await done;
  expect(shown).toEqual([freshOk]);
});

test("a cache miss shows nothing until the fresh answer", async () => {
  const { fetchFn, answer } = controlledFetch();
  const shown: CalendarResult[] = [];
  const done = loadCalendar(fetchFn, (r) => shown.push(r));
  await answer("/api/calendar/cached", { status: "failed", lastSuccess: null });
  expect(shown).toEqual([]);
  const failed: CalendarResult = { status: "failed", lastSuccess: "2026-12-02T03:00:00Z" };
  await answer("/api/calendar", failed);
  await done;
  expect(shown).toEqual([failed]);
});
