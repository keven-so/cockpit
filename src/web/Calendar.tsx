import { useEffect, useState } from "react";
import type { CalendarEvent, CalendarResult } from "../server/calendar";

// Today's calendar. The server fetches the link and decides what counts as today; this widget
// shows the answer in the machine's local time and greys the events that have already ended.
export function Calendar() {
  const [result, setResult] = useState<CalendarResult | null>(null);

  useEffect(() => {
    fetch("/api/calendar")
      .then((res) => (res.ok ? res.json() : { status: "failed" }))
      .catch(() => ({ status: "failed" }))
      .then((body: CalendarResult) => setResult(body));
  }, []);

  if (!result) return null;
  if (result.status === "not_configured") {
    return <p style={{ color: "#666" }}>Add {result.variable} to .env to show today's calendar.</p>;
  }
  if (result.status !== "ok") {
    return (
      <p role="alert" style={{ color: "#b00020" }}>
        Couldn't load the calendar.
      </p>
    );
  }
  if (result.events.length === 0) return <p style={{ color: "#666" }}>Nothing on the calendar today.</p>;
  return <EventList events={result.events} now={new Date()} />;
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
            {event.allDay
              ? "All day"
              : new Date(event.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
          <span style={{ minWidth: 0 }}>{event.title}</span>
        </li>
      ))}
    </ul>
  );
}
