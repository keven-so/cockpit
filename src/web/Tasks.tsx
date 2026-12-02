import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Task } from "../server/db";

// The task list. The server owns the order and what counts as a task; this widget shows
// whatever list the server answers with, and the server's message when it refuses something.
export function Tasks() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  // Each request takes the next number; a response is applied only if it is newer than the
  // last one applied, so a slow earlier answer can't overwrite a newer list.
  const sent = useRef(0);
  const applied = useRef(0);

  async function send(path: string, init: RequestInit | undefined, failure: string): Promise<boolean> {
    const n = ++sent.current;
    try {
      const res = await fetch(path, init);
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(typeof body?.error === "string" ? body.error : failure);
        return false;
      }
      if (n > applied.current) {
        applied.current = n;
        setTasks(body as Task[]);
      }
      setError(null);
      return true;
    } catch {
      setError(failure);
      return false;
    }
  }

  useEffect(() => {
    void send("/api/tasks", undefined, "Couldn't load tasks.");
  }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    const json = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) };
    if (await send("/api/tasks", json, "Couldn't add the task.")) setText("");
  }

  function toggle(task: Task) {
    const json = {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: !task.done }),
    };
    void send(`/api/tasks/${task.id}`, json, "Couldn't update the task.");
  }

  return (
    <div>
      <form onSubmit={add} style={{ display: "flex", gap: "0.5rem" }}>
        <input
          aria-label="New task"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a task"
          style={{ flex: 1, minWidth: 0, font: "inherit", padding: "0.4rem" }}
        />
        <button type="submit" style={{ font: "inherit" }}>
          Add
        </button>
      </form>
      {error && (
        <p role="alert" style={{ color: "#b00020" }}>
          {error}
        </p>
      )}
      {tasks && tasks.length === 0 && <p style={{ color: "#666" }}>No tasks yet.</p>}
      {tasks && tasks.length > 0 && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {tasks.map((task) => (
            <li key={task.id} style={{ padding: "0.25rem 0" }}>
              <label
                style={{
                  display: "flex",
                  gap: "0.5rem",
                  alignItems: "baseline",
                  overflowWrap: "anywhere",
                  textDecoration: task.done ? "line-through" : "none",
                  color: task.done ? "#888" : "inherit",
                }}
              >
                <input type="checkbox" checked={task.done} onChange={() => toggle(task)} />
                {task.text}
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
