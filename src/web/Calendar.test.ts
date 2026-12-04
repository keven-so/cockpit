import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CalendarView, EventList } from "./Calendar";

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
  expect(html).toContain("Fetched at");
});

test("a failure says the calendar couldn't be loaded and when it last loaded", () => {
  const html = view({ status: "failed", lastSuccess: "2026-12-02T03:00:00Z" });
  expect(html).toContain('role="alert"');
  expect(html).toContain("load the calendar.");
  expect(html).toContain("Last loaded");
});

test("a failure with no earlier success shows only the message", () => {
  const html = view({ status: "failed", lastSuccess: null });
  expect(html).toContain("load the calendar.");
  expect(html).not.toContain("Last loaded");
});
