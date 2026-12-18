import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const tempDirs: string[] = [];
const DATABASE_UTILS_PATH = join(import.meta.dir, "..", "src", "utils", "database.ts");
const COMMENT_COMMAND_PATH = join(import.meta.dir, "..", "src", "commands", "comment.ts");

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createRepo(): string {
  const repoDir = mkdtempSync(join(tmpdir(), "lb-mg2732-comment-status-"));
  tempDirs.push(repoDir);

  const init = Bun.spawnSync(["git", "init", "-q"], {
    cwd: repoDir,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (init.exitCode !== 0) {
    throw new Error("Failed to initialize git repo");
  }

  mkdirSync(join(repoDir, ".lb"), { recursive: true });
  return repoDir;
}

async function runEval(cwd: string): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const script = `
    import {
      createLocalIssueComment,
      findIssueCommentByBody,
      getIssueComments,
      updateIssueCommentSyncStatus,
    } from ${JSON.stringify(DATABASE_UTILS_PATH)};

    const created = createLocalIssueComment({
      issueId: "LIN-9001",
      body: "MG-2732 status flip",
      syncStatus: "pending",
    });

    updateIssueCommentSyncStatus(created.id, "failed");
    const afterFail = findIssueCommentByBody({
      issueId: "LIN-9001",
      body: "MG-2732 status flip",
    });

    updateIssueCommentSyncStatus(created.id, "synced");
    const afterSync = findIssueCommentByBody({
      issueId: "LIN-9001",
      body: "MG-2732 status flip",
    });

    console.log(JSON.stringify({
      initial: created.sync_status,
      afterFail: afterFail?.sync_status ?? null,
      afterSync: afterSync?.sync_status ?? null,
      listCount: getIssueComments("LIN-9001", 10).length,
    }));
  `;
  const proc = Bun.spawn(["bun", "-e", script], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode };
}

describe("MG-2732 comment sync status", () => {
  test("updateIssueCommentSyncStatus flips pending → failed → synced", async () => {
    const repoDir = createRepo();
    const result = await runEval(repoDir);
    expect(result.exitCode).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.initial).toBe("pending");
    expect(parsed.afterFail).toBe("failed");
    expect(parsed.afterSync).toBe("synced");
    expect(parsed.listCount).toBe(1);
  });

  test("formatCommentWriteResult never claims delivery for pending or failed", async () => {
    const script = `
      import { formatCommentWriteResult } from ${JSON.stringify(COMMENT_COMMAND_PATH)};
      const base = {
        id: "LOCAL-COMMENT-x",
        issue_id: "LIN-9001",
        body: "b",
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      };
      console.log(JSON.stringify({
        synced: formatCommentWriteResult("Commented", "LIN-9001", { ...base, sync_status: "synced" }),
        pending: formatCommentWriteResult("Commented", "LIN-9001", { ...base, sync_status: "pending" }),
        failed: formatCommentWriteResult("Commented", "LIN-9001", { ...base, sync_status: "failed" }),
        replied: formatCommentWriteResult("Replied", "LIN-9001", { ...base, sync_status: "pending" }),
      }));
    `;
    const repoDir = createRepo();
    const proc = Bun.spawn(["bun", "-e", script], {
      cwd: repoDir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, exitCode] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    expect(exitCode).toBe(0);
    const parsed = JSON.parse(stdout.trim());
    expect(parsed.synced).toContain("(synced)");
    expect(parsed.synced).not.toContain("NOT yet");
    expect(parsed.pending).toContain("NOT yet on Linear");
    expect(parsed.pending).not.toContain("(synced)");
    expect(parsed.failed).toBeNull();
    expect(parsed.replied).toContain("Replied on");
    expect(parsed.replied).toContain("NOT yet on Linear");
  });
});
