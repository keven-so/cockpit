import ical from "node-ical";

// The calendar: today's events from the owner's secret ICS link. The server alone fetches it,
// with GET only, and never logs it or sends it to the page.

export type CalendarEvent = { title: string; start: string; end: string; allDay: boolean };

// What the source returns: today's events from one fetch of the link, or why there are none.
export type CalendarFetch =
  | { status: "ok"; events: CalendarEvent[] }
  | { status: "not_configured"; variable: "ICS_URL" }
  | { status: "failed" };

export type CalendarSource = (now: Date) => Promise<CalendarFetch>;

// What the calendar route answers: events with when they were fetched, which may be from the cache,
// or, when no fetch from today can be shown, when the last successful one was.
export type CalendarResult =
  | { status: "ok"; events: CalendarEvent[]; fetchedAt: string }
  | { status: "not_configured"; variable: "ICS_URL" }
  | { status: "failed"; lastSuccess: string | null };

// The events that overlap today, local midnight to midnight, in start order. node-ical expands
// recurrences, exceptions and time zones; this only picks today's window and the overlap.
export function todaysEvents(ics: string, now: Date): CalendarEvent[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const parsed = ical.sync.parseICS(ics);
  // node-ical parses an HTML page or an empty body to {} without throwing; only a real calendar has a VCALENDAR.
  if (!parsed.vcalendar) throw new Error("not a calendar");
  const events: CalendarEvent[] = [];
  for (const item of Object.values(parsed)) {
    if (item?.type !== "VEVENT") continue;
    // `to` is inclusive, so the overlap check below decides what counts as today.
    for (const inst of ical.expandRecurringEvent(item, { from: start, to: end, expandOngoing: true })) {
      const overlaps = inst.start < end && (inst.end > start || (+inst.end === +inst.start && inst.start >= start));
      if (!overlaps) continue;
      const s = inst.summary;
      const title = (typeof s === "string" ? s : s?.val) || "(no title)";
      events.push({ title, start: inst.start.toISOString(), end: inst.end.toISOString(), allDay: inst.isFullDay });
    }
  }
  return events.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

// The calendar source for a link. Without one it says which variable to add. An error response, a
// fetch that takes longer than `timeoutMs` or a body that isn't a calendar is failed, reported
// without the link or the error, since either can carry the secret URL.
export function createCalendar(url: string | undefined, fetchFn: typeof fetch = fetch, timeoutMs = 5000): CalendarSource {
  return async (now) => {
    if (!url?.trim()) return { status: "not_configured", variable: "ICS_URL" };
    try {
      const res = await fetchFn(url, { method: "GET", signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) return { status: "failed" };
      return { status: "ok", events: todaysEvents(await res.text(), now) };
    } catch {
      return { status: "failed" };
    }
  };
}
