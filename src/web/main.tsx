import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

// Record this open for the bet (PRD "The bet"). Called once per page load, outside any component,
// so StrictMode's doubled effects can't record it twice. A failure only costs one count, so it is logged.
fetch("/api/opens", { method: "POST" })
  .then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  })
  .catch((e) => console.error("Couldn't record this open", e));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
