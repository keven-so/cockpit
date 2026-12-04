import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { serverPort } from "./src/server/port";

// In development the UI runs on Vite (5173) and calls the API server on PORT (default 3210).
const api = `http://127.0.0.1:${serverPort()}`;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": api,
      "/health": api,
    },
  },
});
