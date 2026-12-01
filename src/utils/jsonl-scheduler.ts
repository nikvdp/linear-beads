/**
 * Debounced JSONL export scheduler.
 * Schedules an out-of-process export so foreground commands stay fast.
 */

import { spawn } from "child_process";
import { isCompiledBinary } from "./runtime.js";

const DISABLED =
  process.argv.at(-1) === "--worker" || process.argv.at(-1) === "--export-worker";

let exportTimer: NodeJS.Timeout | null = null;
let exportInFlight = false;

/**
 * Spawn a lightweight export worker (compiled or bun dev) to write .lb/issues.jsonl.
 */
function spawnExportWorker(): void {
  // Avoid spawning multiple overlapping workers; give the last one a chance to run.
  if (exportInFlight) return;
  exportInFlight = true;

  try {
    const execPath = process.execPath;
    const isCompiled = isCompiledBinary(execPath);

    let cmd: string;
    let args: string[];

    if (isCompiled) {
      cmd = execPath;
      args = ["--export-worker"];
    } else {
      // Dev mode: run cli.ts through bun
      const cliPath = import.meta.path.replace(/jsonl-scheduler\.[tj]s$/, "../cli.ts");
      cmd = execPath;
      args = ["run", cliPath, "--export-worker"];
    }

    const child = spawn(cmd, args, {
      detached: true,
      stdio: "ignore",
      cwd: process.cwd(),
    });

    child.unref();
  } catch (error) {
    console.error("Warning: Failed to spawn JSONL export worker:", error);
  } finally {
    // Allow future spawns after a short buffer
    // Use .unref() so this timer doesn't keep the process alive
    setTimeout(() => {
      exportInFlight = false;
    }, 2000).unref();
  }
}

/**
 * Request an export, debounced to coalesce bursts of cache writes.
 */
export function requestJsonlExport(): void {
  if (DISABLED) return;

  if (exportTimer) {
    clearTimeout(exportTimer);
  }

  exportTimer = setTimeout(() => {
    exportTimer = null;
    spawnExportWorker();
  }, 750);
  // Don't let this timer keep the process alive - export will happen
  // in background worker anyway if process exits before timer fires
  exportTimer.unref();
}
