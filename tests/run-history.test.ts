import { mkdtempSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  listAnswerRuns,
  listPlayableRuns,
  readRunAnswer,
  readRunHistory,
  readRunPlayable,
  runAccess,
  recordRun,
  runDir,
  writeRunMeta,
  type RunMeta,
} from "../scripts/lib/run-history";

function meta(runId: string, over: Partial<RunMeta> = {}): RunMeta {
  return {
    runId,
    source: "player",
    question: "解方程 2x + 3 = 7",
    createdAt: "2026-11-06T00:00:00.000Z",
    status: "completed",
    compiledOk: true,
    ...over,
  };
}

describe("run 历史与标识", () => {
  it("recordRun 写 meta 并可重建历史", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-runs-"));
    recordRun(meta("run-1"), base);
    recordRun(meta("run-2", { question: "画一个电路" }), base);

    expect(existsSync(join(runDir("run-1", base), "meta.json"))).toBe(true);
    const history = readRunHistory(base);
    expect(history.map((e) => e.runId)).toEqual(["run-2", "run-1"]);
    expect(history[0]!.question).toBe("画一个电路");
  });

  it("同一 runId 再记录会更新而不是重复", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-runs-"));
    recordRun(meta("run-1"), base);
    recordRun(meta("run-1", { status: "failed", error: "boom" }), base);
    const history = readRunHistory(base);
    expect(history).toHaveLength(1);
    expect(history[0]!.status).toBe("failed");
    const onDisk = JSON.parse(readFileSync(join(runDir("run-1", base), "meta.json"), "utf-8")) as RunMeta;
    expect(onDisk.error).toBe("boom");
  });

  it("meta 单独写也可发现", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-runs-"));
    expect(readRunHistory(base)).toEqual([]);
    writeRunMeta(meta("run-x"), base);
    expect(existsSync(join(runDir("run-x", base), "meta.json"))).toBe(true);
    expect(readRunHistory(base).map((entry) => entry.runId)).toEqual(["run-x"]);
  });
});

describe("历史播放列表（AI 历史）", () => {
  it("列出可播放运行并防路径穿越", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-runs-"));

    // run-1：meta + playable（通过 recordRun 写 meta/index）
    recordRun(meta("run-1", { question: "解方程 2x+3=7" }), base);
    writeFileSync(join(runDir("run-1", base), "playable.json"), '{"duration":1}', "utf-8");

    // run-2：无 meta，但有 summary + playable（旧运行兜底识别）
    mkdirSync(runDir("run-2", base), { recursive: true });
    writeFileSync(
      join(runDir("run-2", base), "summary.json"),
      JSON.stringify({ question: "画一个电路", status: "completed", compiledOk: true }),
      "utf-8"
    );
    writeFileSync(join(runDir("run-2", base), "playable.json"), '{"duration":2}', "utf-8");

    // run-3：有 meta 但没有 playable → 不可播放，不列出
    writeRunMeta(meta("run-3"), base);

    // run-4：只有 meta + 运行清单（新生成的运行不再保存 playable，打开时现算）→ 列出
    writeRunMeta(meta("run-4"), base);
    mkdirSync(join(runDir("run-4", base), "runs"), { recursive: true });
    writeFileSync(join(runDir("run-4", base), "runs", "run-4.json"), "{}", "utf-8");

    // run-5：只有运行清单、没有 meta（如实验脚本的输出）→ 现算读不到问题，打不开，不列出
    mkdirSync(join(runDir("run-5", base), "runs"), { recursive: true });
    writeFileSync(join(runDir("run-5", base), "runs", "run-5.json"), "{}", "utf-8");

    // 内部目录 → 跳过
    mkdirSync(runDir("_internal", base), { recursive: true });
    writeFileSync(join(runDir("_internal", base), "playable.json"), "{}", "utf-8");

    const runs = listPlayableRuns(base);
    expect(runs.map((r) => r.runId).sort()).toEqual(["run-1", "run-2", "run-4"]);
    expect(runs.find((r) => r.runId === "run-2")!.question).toBe("画一个电路");

    // 列表与打开共用同一个判定。
    expect(["run-1", "run-2", "run-3", "run-4", "run-5", "_internal", "../escape"].map((id) => runAccess(id, base))).toEqual([
      "snapshot",
      "snapshot",
      undefined,
      "live",
      undefined,
      undefined,
      undefined,
    ]);

    expect(readRunPlayable("run-1", base)).toBe('{"duration":1}');
    expect(readRunPlayable("run-3", base)).toBeUndefined();
    expect(readRunPlayable("../escape", base)).toBeUndefined();
    expect(readRunPlayable("_internal", base)).toBeUndefined();
  });
});

describe("文本回答运行", () => {
  function writeAnswer(base: string, runId: string, payload: unknown = { schemaVersion: "answer/1", id: "a-1", blocks: [], citations: [] }): void {
    mkdirSync(runDir(runId, base), { recursive: true });
    writeFileSync(join(runDir(runId, base), "answer.json"), JSON.stringify(payload), "utf-8");
  }

  it("answer 运行单独列出且不可播放", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-runs-"));
    recordRun(meta("answer-1", { source: "answer", kind: "answer", question: "什么是所有权" }), base);
    writeAnswer(base, "answer-1");
    recordRun(meta("lesson-1"), base);
    writeFileSync(join(runDir("lesson-1", base), "playable.json"), '{"duration":1}', "utf-8");

    expect(runAccess("answer-1", base)).toBeUndefined();
    expect(listPlayableRuns(base).map((r) => r.runId)).toEqual(["lesson-1"]);
    expect(listAnswerRuns(base).map((r) => r.runId)).toEqual(["answer-1"]);
    expect(readRunAnswer("answer-1", base)?.id).toBe("a-1");
  });

  it("answer.json 缺失或损坏返回空", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-runs-"));
    recordRun(meta("answer-1", { source: "answer", kind: "answer" }), base);
    expect(readRunAnswer("answer-1", base)).toBeUndefined();

    writeAnswer(base, "answer-2", { schemaVersion: "other/1" });
    expect(readRunAnswer("answer-2", base)).toBeUndefined();
    expect(readRunAnswer("../escape", base)).toBeUndefined();
  });
});
