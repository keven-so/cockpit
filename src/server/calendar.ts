import ical from "node-ical";

// The calendar: today's events from the owner's secret ICS link. The server alone fetches it,
// with GET only, and never logs it or sends it to the page.

export type CalendarEvent = { title: string; start: string; end: string; allDay: boolean };

export type CalendarResult =
  | { status: "ok"; events: CalendarEvent[] }
  | { status: "not_configured"; variable: "ICS_URL" }
  | { status: "failed" };

export type CalendarSource = (now: Date) => Promise<CalendarResult>;

// The events that overlap today, local midnight to midnight, in start order. node-ical expands
// recurrences, exceptions and time zones; this only picks today's window and the overlap.
export function todaysEvents(ics: string, now: Date): CalendarEvent[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const events: CalendarEvent[] = [];
  for (const item of Object.values(ical.sync.parseICS(ics))) {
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

// The calendar source for a link. Without one it says which variable to add. A failed fetch is
// reported without the link or the error, since either can carry the secret URL.
export function createCalendar(url: string | undefined, fetchFn: typeof fetch = fetch): CalendarSource {
  return async (now) => {
    if (!url?.trim()) return { status: "not_configured", variable: "ICS_URL" };
    try {
      const res = await fetchFn(url, { method: "GET" });
      if (!res.ok) return { status: "failed" };
      return { status: "ok", events: todaysEvents(await res.text(), now) };
    } catch {
      return { status: "failed" };
    }
  };
}
