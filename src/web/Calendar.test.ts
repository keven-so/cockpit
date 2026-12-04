import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EventList } from "./Calendar";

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
