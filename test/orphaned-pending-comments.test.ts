import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  closeDatabase,
  createLocalIssueComment,
  findIssueCommentByBody,
  getPendingOutboxItems,
  queueOutboxItem,
} from "../src/utils/database.js";
import { reloadConfig } from "../src/utils/config.js";
import { reconcileOrphanedPendingComments } from "../src/utils/outbox-processor.js";

const originalCwd = process.cwd();
let repoDir: string | undefined;

function createRepo(config: Record<string, unknown> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "lb-orphan-pending-"));
  const init = Bun.spawnSync(["git", "init", "-q"], {
    cwd: dir,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (init.exitCode !== 0) {
    throw new Error("Failed to initialize temp git repo");
  }
  mkdirSync(join(dir, ".lb"), { recursive: true });
  writeFileSync(join(dir, ".lb", "config.jsonc"), `${JSON.stringify(config, null, 2)}\n`);
  return dir;
}

beforeEach(() => {
  closeDatabase();
  repoDir = createRepo();
  process.chdir(repoDir);
  reloadConfig();
});

afterEach(() => {
  closeDatabase();
  if (repoDir) {
    process.chdir(originalCwd);
    rmSync(repoDir, { recursive: true, force: true });
    repoDir = undefined;
  }
});

// A cutoff in the future makes every existing row look older than the
// default 7-day window without rewriting created_at.
const FUTURE_CUTOFF = new Date(Date.now() + 60_000).toISOString();

describe("reconcileOrphanedPendingComments", () => {
  test("re-queues a pending comment whose outbox row is gone", async () => {
    createLocalIssueComment({
      issueId: "ISSUE-1",
      body: "orphaned delivery",
      syncStatus: "pending",
    });

    const result = await reconcileOrphanedPendingComments({
      cutoffIso: FUTURE_CUTOFF,
      fetchRemote: async () => [],
    });

    expect(result.requeued).toBe(1);
    expect(result.synced).toBe(0);
    const queued = getPendingOutboxItems().filter((item) => item.operation === "comment_create");
    expect(queued.length).toBe(1);
    expect(queued[0].payload).toMatchObject({ body: "orphaned delivery" });
  });

  test("marks synced when the comment actually exists remotely", async () => {
    createLocalIssueComment({
      issueId: "ISSUE-1",
      body: "landed remotely",
      syncStatus: "pending",
    });

    const result = await reconcileOrphanedPendingComments({
      cutoffIso: FUTURE_CUTOFF,
      fetchRemote: async () => [{ body: "landed remotely", parent_id: null } as never],
    });

    expect(result.synced).toBe(1);
    expect(result.requeued).toBe(0);
    expect(
      findIssueCommentByBody({
        issueId: "ISSUE-1",
        body: "landed remotely",
        syncStatus: "synced",
      })
    ).toBeDefined();
    expect(
      getPendingOutboxItems().filter((item) => item.operation === "comment_create")
    ).toHaveLength(0);
  });

  test("leaves a pending comment with an in-flight outbox row alone", async () => {
    createLocalIssueComment({
      issueId: "ISSUE-1",
      body: "still queued",
      syncStatus: "pending",
    });
    queueOutboxItem("comment_create", { issueId: "ISSUE-1", body: "still queued" }, "ISSUE-1");

    const result = await reconcileOrphanedPendingComments({
      cutoffIso: FUTURE_CUTOFF,
      fetchRemote: async () => [],
    });

    expect(result).toEqual({ synced: 0, requeued: 0 });
    expect(
      getPendingOutboxItems().filter((item) => item.operation === "comment_create")
    ).toHaveLength(1);
  });

  test("skips entirely in local-only mode", async () => {
    closeDatabase();
    repoDir = createRepo({ local_only: true });
    process.chdir(repoDir);
    reloadConfig();

    createLocalIssueComment({
      issueId: "ISSUE-1",
      body: "local pending",
      syncStatus: "pending",
    });

    const result = await reconcileOrphanedPendingComments({
      cutoffIso: FUTURE_CUTOFF,
      fetchRemote: async () => {
        throw new Error("must not be called in local-only mode");
      },
    });

    expect(result).toEqual({ synced: 0, requeued: 0 });
  });

  test("leaves the row pending when the remote check fails", async () => {
    createLocalIssueComment({
      issueId: "ISSUE-1",
      body: "remote down",
      syncStatus: "pending",
    });

    const result = await reconcileOrphanedPendingComments({
      cutoffIso: FUTURE_CUTOFF,
      fetchRemote: async () => {
        throw new Error("network down");
      },
    });

    expect(result).toEqual({ synced: 0, requeued: 0 });
    expect(
      findIssueCommentByBody({
        issueId: "ISSUE-1",
        body: "remote down",
        syncStatus: "pending",
      })
    ).toBeDefined();
    expect(
      getPendingOutboxItems().filter((item) => item.operation === "comment_create")
    ).toHaveLength(0);
  });
});
