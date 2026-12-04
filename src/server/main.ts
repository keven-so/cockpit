import { join } from "node:path";
import { serveStatic } from "hono/bun";
import { createApp } from "./app";
import { createCalendar } from "./calendar";
import { openDb } from "./db";
import { serverPort } from "./port";

// Production mode: one process serves the API and the built UI from dist/.
// Settings come from the environment; Bun loads .env from the working directory.
const port = serverPort();
const dataDir = process.env.DATA_DIR ?? "data";
const db = openDb(join(dataDir, "app.db"));
const app = createApp(db, { calendar: createCalendar(process.env.ICS_URL) });
app.use("/*", serveStatic({ root: "./dist" }));
app.get("*", serveStatic({ path: "./dist/index.html" }));

const server = Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch });
console.log(`App on http://127.0.0.1:${server.port}`);
