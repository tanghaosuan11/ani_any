import { existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanupTempFiles, pruneRuns } from "../scripts/lib/run-gc";
import { runDir, writeRunMeta, type RunMeta } from "../scripts/lib/run-history";

function meta(runId: string, createdAt: string, over: Partial<RunMeta> = {}): RunMeta {
  return { runId, source: "player", question: runId, createdAt, status: "completed", ...over };
}

describe("run 目录保留", () => {
  it("默认只报告，删除时保留最近版本", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-runs-gc-"));
    for (const id of ["r1", "r2", "r3", "r4"]) writeRunMeta(meta(id, `2026-01-0${id.slice(1)}T00:00:00.000Z`), base);

    expect(pruneRuns(base, { keep: 2 }).removed.map((run) => run.runId)).toEqual(["r2", "r1"]);
    expect(existsSync(runDir("r1", base))).toBe(true);

    const result = pruneRuns(base, { keep: 2, dryRun: false });
    expect(result.kept.map((run) => run.runId)).toEqual(["r4", "r3"]);
    expect(existsSync(runDir("r1", base))).toBe(false);
    expect(existsSync(runDir("r4", base))).toBe(true);
  });

  it("删 run 时音频一起删", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-audio-gc-"));
    writeRunMeta(meta("r1", "2026-01-01T00:00:00.000Z"), base);
    writeRunMeta(meta("r2", "2026-01-02T00:00:00.000Z"), base);
    const audio = join(runDir("r1", base), "audio", "track.mp3");
    mkdirSync(join(runDir("r1", base), "audio"), { recursive: true });
    writeFileSync(audio, "mp3", "utf-8");

    pruneRuns(base, { keep: 1, dryRun: false });
    expect(existsSync(runDir("r1", base))).toBe(false);
    expect(existsSync(audio)).toBe(false);
  });

  it("目录不存在返回空", () => {
    expect(pruneRuns(join(tmpdir(), `aniany-missing-${Date.now()}`), {})).toEqual({ kept: [], removed: [] });
  });

  it("无 meta 的旧 run 也参与保留", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-runs-gc-"));
    const old = join(base, "run-old");
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, "summary.json"), JSON.stringify({ createdAt: "2026-01-01T00:00:00.000Z", status: "completed" }), "utf-8");
    writeFileSync(join(old, "playable.json"), "{}", "utf-8");
    writeRunMeta(meta("run-new", "2026-01-02T00:00:00.000Z"), base);

    const result = pruneRuns(base, { keep: 1, dryRun: false });
    expect(result.removed.map((run) => run.runId)).toEqual(["run-old"]);
    expect(existsSync(old)).toBe(false);
  });

  it("清理崩溃遗留的 tmp", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-tmp-gc-"));
    const old = join(base, "old.tmp");
    const fresh = join(base, "fresh.tmp");
    writeFileSync(old, "", "utf-8");
    writeFileSync(fresh, "", "utf-8");
    const past = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(old, past, past);

    expect(cleanupTempFiles(base)).toBe(1);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  it("收藏与运行中不参与淘汰", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-runs-gc-"));
    writeRunMeta(meta("r1", "2026-01-01T00:00:00.000Z", { pinned: true }), base);
    writeRunMeta(meta("r2", "2026-01-02T00:00:00.000Z", { status: "running" }), base);
    writeRunMeta(meta("r3", "2026-01-03T00:00:00.000Z"), base);
    writeRunMeta(meta("r4", "2026-01-04T00:00:00.000Z"), base);

    const result = pruneRuns(base, { keep: 1, dryRun: false });
    expect(result.kept.map((run) => run.runId).sort()).toEqual(["r1", "r2", "r4"]);
    expect(result.removed.map((run) => run.runId)).toEqual(["r3"]);
  });
});
