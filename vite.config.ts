import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { TIMES, calendarFile } from "./src/checkin/times.mjs";
import { execSync } from "node:child_process";

const BUILD = (() => {
  try {
    return execSync("git rev-parse --short HEAD").toString().trim();
  } catch {
    return String(Date.now());
  }
})();

// version.json lets an open or home-screen copy of the app notice a newer deploy and reload.
const version = (): Plugin => ({
  name: "build-version",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD }) });
  },
});

const reminders = (): Plugin => ({
  name: "reminder-calendars",
  generateBundle() {
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    for (const t of TIMES) this.emitFile({ type: "asset", fileName: `reminders/${t.replace(":", "")}.ics`, source: calendarFile(t, day) });
  },
});

export default defineConfig({
  base: "./",
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [react(), version(), reminders()],
});
