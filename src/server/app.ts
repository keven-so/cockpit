import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { createCalendar, type CalendarSource } from "./calendar";
import { addTask, countEvents, listTasks, recordEvent, setTaskDone } from "./db";

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
// Outside sources are passed in; one left out is not configured, so tests never reach a real one.
export function createApp(db: Database, sources: { calendar?: CalendarSource } = {}): Hono {
  const calendar = sources.calendar ?? createCalendar(undefined);
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/events/count", (c) => c.json(countEvents(db)));

  // Opens. The page posts here once each time it loads; `bun run stats` counts the mornings.
  app.post("/api/opens", (c) => {
    recordEvent(db, "opened");
    return c.body(null, 204);
  });

  // Tasks. Every change answers with the whole list in order, so the page shows exactly what the server holds.
  app.get("/api/tasks", (c) => c.json(listTasks(db)));
  app.post("/api/tasks", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (typeof body?.text !== "string") return c.json({ error: "text is required" }, 400);
    if (!addTask(db, body.text)) return c.json({ error: "A task needs some text." }, 400);
    return c.json(listTasks(db), 201);
  });
  app.patch("/api/tasks/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const body = await c.req.json().catch(() => null);
    if (!Number.isInteger(id) || id < 1 || typeof body?.done !== "boolean") {
      return c.json({ error: "Send { done: true or false } for a task id." }, 400);
    }
    if (!setTaskDone(db, id, body.done)) return c.json({ error: "No such task." }, 404);
    return c.json(listTasks(db));
  });

  // Calendar. Always answers 200 with ok, not_configured or failed; the link itself never leaves the server.
  app.get("/api/calendar", async (c) => c.json(await calendar(new Date())));
  return app;
}
