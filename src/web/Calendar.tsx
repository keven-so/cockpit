import { useEffect, useState } from "react";
import type { CalendarEvent, CalendarResult } from "../server/calendar";

// Today's calendar. The server fetches the link and decides what counts as today; this widget
// shows the answer in the machine's local time and greys the events that have already ended.
export function Calendar() {
  const [result, setResult] = useState<CalendarResult | null>(null);

  useEffect(() => {
    loadCalendar(fetch, setResult);
  }, []);

  return result ? <CalendarView result={result} /> : null;
}

// Asks for the cached events and a fresh fetch at once. The cache is shown only while the fresh
// answer hasn't arrived, and a cache miss shows nothing, so no error flashes before the fresh answer.
export function loadCalendar(fetchFn: typeof fetch, show: (result: CalendarResult) => void): Promise<void> {
  let live = false;
  const get = (path: string): Promise<CalendarResult> =>
    fetchFn(path)
      .then((res) => (res.ok ? res.json() : { status: "failed", lastSuccess: null }))
      .catch(() => ({ status: "failed", lastSuccess: null }));
  const cached = get("/api/calendar/cached").then((body) => {
    if (!live && body.status === "ok") show(body);
  });
  const fresh = get("/api/calendar").then((body) => {
    live = true;
    show(body);
  });
  return Promise.all([cached, fresh]).then(() => {});
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// One answer from the calendar route. A failure says when the calendar last loaded, with its date,
// since that may be an earlier day.
export function CalendarView({ result }: { result: CalendarResult }) {
  if (result.status === "not_configured") {
    return <p style={{ color: "#666" }}>Add {result.variable} to .env to show today's calendar.</p>;
  }
  if (result.status === "failed") {
    const last = result.lastSuccess
      ? ` Last loaded ${new Date(result.lastSuccess).toLocaleString([], {
          weekday: "short",
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        })}.`
      : "";
    return (
      <p role="alert" style={{ color: "#b00020" }}>
        Couldn't load the calendar.{last}
      </p>
    );
  }
  return (
    <>
      {result.events.length === 0 ? (
        <p style={{ color: "#666" }}>Nothing on the calendar today.</p>
      ) : (
        <EventList events={result.events} now={new Date()} />
      )}
      <p style={{ color: "#666", fontSize: "0.85em" }}>Fetched at {time(result.fetchedAt)}</p>
    </>
  );
}

// Today's events, each with its start time and title; those that ended before `now` are greyed.
export function EventList({ events, now }: { events: CalendarEvent[]; now: Date }) {
  return (
    <ul style={{ listStyle: "none", padding: 0 }}>
      {events.map((event, i) => (
        <li
          key={i}
          style={{
            display: "flex",
            gap: "0.75rem",
            padding: "0.25rem 0",
            overflowWrap: "anywhere",
            color: new Date(event.end) <= now ? "#888" : "inherit",
          }}
        >
          <span style={{ flex: "none", fontVariantNumeric: "tabular-nums" }}>
            {event.allDay ? "All day" : time(event.start)}
          </span>
          <span style={{ minWidth: 0 }}>{event.title}</span>
        </li>
      ))}
    </ul>
  );
}
