import { mkdirSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { RunLockError, withRunLock } from "../../scripts/lib/run-lock";

const bases: string[] = [];

function tempBase(): string {
  const base = mkdtempSync(join(tmpdir(), "aniany-lock-"));
  mkdirSync(join(base, "run-test"), { recursive: true });
  bases.push(base);
  return base;
}

afterAll(() => {
  for (const base of bases) rmSync(base, { recursive: true, force: true });
});

function deferred(): { promise: Promise<void>; resolve(): void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("跨进程写锁", () => {
  it("同一 run 只允许一个持有者", async () => {
    const baseDir = tempBase();
    const gate = deferred();
    const first = withRunLock("run-test", () => gate.promise, { baseDir, timeoutMs: 200 });
    await expect(withRunLock("run-test", async () => "second", { baseDir, timeoutMs: 50, retryMs: 10 })).rejects.toBeInstanceOf(
      RunLockError
    );
    gate.resolve();
    await first;
    await expect(withRunLock("run-test", async () => "third", { baseDir, timeoutMs: 50 })).resolves.toBe("third");
  });

  it("任务抛错也会释放锁", async () => {
    const baseDir = tempBase();
    await expect(withRunLock("run-test", async () => Promise.reject(new Error("boom")), { baseDir })).rejects.toThrow("boom");
    await expect(withRunLock("run-test", async () => "ok", { baseDir, timeoutMs: 50 })).resolves.toBe("ok");
  });

  it("过期锁会被接管", async () => {
    const baseDir = tempBase();
    const lock = join(baseDir, "run-test", ".lock");
    mkdirSync(lock);
    const ancient = new Date(Date.now() - 60 * 60_000);
    utimesSync(lock, ancient, ancient);
    await expect(withRunLock("run-test", async () => "taken", { baseDir, staleMs: 60_000, timeoutMs: 200 })).resolves.toBe("taken");
  });

  it("非法 runId 直接拒绝", async () => {
    await expect(withRunLock("../escape", async () => "nope", { baseDir: tempBase() })).rejects.toBeInstanceOf(RunLockError);
  });

  it("运行目录不存在时给明确错误", async () => {
    await expect(withRunLock("run-missing", async () => "x", { baseDir: tempBase() })).rejects.toThrow(
      "运行 run-missing 不存在"
    );
  });
});
