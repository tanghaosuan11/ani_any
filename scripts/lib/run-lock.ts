import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AI_RUNS_DIR, isSafeRunId, runDir } from "./run-history";

/**
 * 跨进程写锁：进程内 runExclusive 挡不住另一个调试器 / 脚本同时写同一个 run。
 * 用 mkdir 的原子性占锁，锁目录里写 owner.json；超时或过期（默认 10 分钟）才接管。
 */
export interface RunLockOptions {
  baseDir?: string;
  /** 等锁上限（毫秒）。 */
  timeoutMs?: number;
  /** 锁目录超过这个时长视为僵尸。 */
  staleMs?: number;
  /** 轮询间隔（测试可调小）。 */
  retryMs?: number;
}

export interface RunLockOwner {
  pid: number;
  at: string;
  host?: string;
}

export class RunLockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RunLockError";
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isExist(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "EEXIST";
}

function readOwner(lock: string): RunLockOwner | undefined {
  try {
    return JSON.parse(readFileSync(join(lock, "owner.json"), "utf-8")) as RunLockOwner;
  } catch {
    return undefined;
  }
}

function isStale(lock: string, staleMs: number): boolean {
  try {
    return Date.now() - statSync(lock).mtimeMs > staleMs;
  } catch {
    return true;
  }
}

export async function withRunLock<T>(
  runId: string,
  task: () => Promise<T>,
  options: RunLockOptions = {}
): Promise<T> {
  if (!isSafeRunId(runId)) throw new RunLockError(`runId 不合法：${runId}`);
  const baseDir = options.baseDir ?? AI_RUNS_DIR;
  const dir = runDir(runId, baseDir);
  if (!existsSync(dir)) throw new RunLockError(`运行 ${runId} 不存在`);
  const lock = join(dir, ".lock");
  const timeoutMs = options.timeoutMs ?? 5000;
  const staleMs = options.staleMs ?? 10 * 60_000;
  const retryMs = options.retryMs ?? 100;
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    try {
      mkdirSync(lock);
      writeFileSync(
        join(lock, "owner.json"),
        JSON.stringify({ pid: process.pid, at: new Date().toISOString() } satisfies RunLockOwner),
        "utf-8"
      );
      break;
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "ENOENT") {
        throw new RunLockError(`运行 ${runId} 不存在`);
      }
      if (!isExist(error)) throw error;
      if (isStale(lock, staleMs)) {
        rmSync(lock, { recursive: true, force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        const owner = readOwner(lock);
        throw new RunLockError(
          `运行 ${runId} 正在被另一个进程编辑${owner ? `（pid ${owner.pid}，开始于 ${owner.at}）` : ""}；等它结束或删除 ${lock}`
        );
      }
      await sleep(retryMs);
    }
  }

  try {
    return await task();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
