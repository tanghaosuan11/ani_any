import { existsSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { listRunIds, runDir, type RunMeta } from "./run-history";

export interface RunCandidate {
  runId: string;
  createdAt: string;
  status?: string;
  pinned: boolean;
}

export interface PruneRunsOptions {
  /** 保留最近多少个未收藏、非运行中的 run；缺省 20。 */
  keep?: number;
  /** 缺省 true，只报告不删除。 */
  dryRun?: boolean;
}

export interface PruneRunsResult {
  kept: RunCandidate[];
  removed: RunCandidate[];
}

function readMeta(baseDir: string, runId: string): RunMeta | undefined {
  try {
    return JSON.parse(readFileSync(join(runDir(runId, baseDir), "meta.json"), "utf-8")) as RunMeta;
  } catch {
    return undefined;
  }
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function candidate(baseDir: string, runId: string): RunCandidate | undefined {
  const meta = readMeta(baseDir, runId);
  if (meta) {
    return {
      runId,
      createdAt: meta.createdAt,
      ...(meta.status ? { status: meta.status } : {}),
      pinned: meta.pinned === true,
    };
  }

  const dir = runDir(runId, baseDir);
  const summary = readJson(join(dir, "summary.json"));
  const hasData =
    existsSync(join(dir, "playable.json")) ||
    isRecord(summary) ||
    existsSync(join(dir, "runs", `${runId}.json`));
  if (!hasData) return undefined;
  return {
    runId,
    createdAt: isRecord(summary) && typeof summary.createdAt === "string" ? summary.createdAt : statSync(dir).mtime.toISOString(),
    ...(isRecord(summary) && typeof summary.status === "string" ? { status: summary.status } : {}),
    pinned: false,
  };
}

/** 按创建时间保留最近 keep 个 run；收藏和运行中的 run 不参与淘汰。 */
export function pruneRuns(baseDir: string, options: PruneRunsOptions = {}): PruneRunsResult {
  const keep = Math.max(1, Math.floor(options.keep ?? 20));
  const candidates: RunCandidate[] = [];
  for (const runId of listRunIds(baseDir)) {
    const item = candidate(baseDir, runId);
    if (item) candidates.push(item);
  }
  candidates.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.runId.localeCompare(a.runId));

  const kept: RunCandidate[] = [];
  const removed: RunCandidate[] = [];
  let recent = 0;
  for (const item of candidates) {
    const active = item.status === "pending" || item.status === "running";
    if (item.pinned || active || recent < keep) {
      kept.push(item);
      if (!item.pinned && !active) recent++;
    } else {
      removed.push(item);
    }
  }

  if (options.dryRun === false) {
    for (const item of removed) rmSync(runDir(item.runId, baseDir), { recursive: true, force: true });
  }
  return { kept, removed };
}

/** 清理崩溃遗留的 .tmp；只删超过 olderThanMs 的文件。 */
export function cleanupTempFiles(baseDir: string, olderThanMs = 60 * 60 * 1000): number {
  if (!existsSync(baseDir)) return 0;
  const cutoff = Date.now() - olderThanMs;
  let removed = 0;
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (!entry.name.includes(".tmp")) continue;
      try {
        if (statSync(path).mtimeMs < cutoff) {
          unlinkSync(path);
          removed++;
        }
      } catch {
        // 文件已消失或不可读，跳过。
      }
    }
  };
  walk(baseDir);
  return removed;
}
