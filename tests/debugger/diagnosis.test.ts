import { describe, expect, it } from "vitest";
import type { Diagnostic } from "@aniany/contracts";
import type { ManifestView, StageRunView, Timing } from "@aniany/debug-contracts";
import { diagnoseRun } from "@aniany/debug-core";

function stage(id: string, patch: Partial<StageRunView> = {}): StageRunView {
  return {
    stageId: id,
    stageRunId: `sr-${id}`,
    status: "succeeded",
    contractVersion: "1",
    inputRefs: [],
    attempts: 1,
    repairs: 0,
    startedAt: "2026-01-01T00:00:00.000Z",
    ...patch,
  };
}

function view(stages: StageRunView[], status = "completed", outputs: Record<string, unknown> = { compile: { contentHash: "c" } }): ManifestView {
  return {
    runId: "run-x",
    workflowId: "w",
    workflowVersion: "1",
    status,
    seedHash: "s",
    stageRuns: stages,
    createdAt: "",
    updatedAt: "",
    outputs: outputs as ManifestView["outputs"],
  };
}

describe("运行诊断", () => {
  it("失败阶段给出错误与阶段 id", () => {
    const result = diagnoseRun({
      manifest: view(
        [stage("compile", { status: "failed", failure: { code: "COMPILE_X", message: "坏了", retryable: false } })],
        "failed"
      ),
    });
    expect(result.findings[0]).toMatchObject({ code: "failed-stage", severity: "error", stageId: "compile" });
    expect(result.findings[0]?.detail).toContain("COMPILE_X");
    expect(result.summary).toBe("发现 1 个错误");
  });

  it("跳过与重试给出提示或警告", () => {
    const result = diagnoseRun({
      manifest: view([stage("scenario", { status: "skipped", skipReason: "no-scenario" }), stage("direction", { attempts: 2, repairs: 1 })]),
    });
    expect(result.findings.map((finding) => finding.code)).toEqual(["retry", "skipped-stage"]);
  });

  it("跳过阶段按原因合并", () => {
    const result = diagnoseRun({
      manifest: view([
        stage("source", { status: "skipped", skipReason: "resume" }),
        stage("knowledge", { status: "skipped", skipReason: "resume" }),
        stage("compile"),
      ]),
    });
    const skipped = result.findings.find((finding) => finding.code === "skipped-stage");
    expect(skipped?.title).toBe("2 个阶段被跳过（resume）");
    expect(skipped?.detail).toBe("source / knowledge");
  });

  it("compile 诊断按严重度计入错误", () => {
    const issues: Diagnostic[] = [
      { code: "COMPILE_OVERFLOW", severity: "error", message: "溢出了" },
      { code: "COMPILE_TEXT", severity: "warning", message: "文案太长" },
    ];
    const finding = diagnoseRun({ manifest: view([stage("compile")]), compileIssues: issues }).findings.find(
      (item) => item.code === "compile-issues"
    );
    expect(finding).toMatchObject({ severity: "error", title: "compile 诊断 2 条（1 个错误）" });
    expect(finding?.detail).toContain("COMPILE_OVERFLOW");
  });

  it("干净运行给出正常摘要", () => {
    const result = diagnoseRun({ manifest: view([stage("source"), stage("compile")]) });
    expect(result.summary).toBe("没有明显问题：2 个阶段");
    expect(result.findings.filter((finding) => finding.severity !== "info")).toEqual([]);
  });

  it("编辑与最慢阶段作为提示", () => {
    const timing: Timing = {
      totalMs: 2000,
      stages: [
        { stageId: "compile", status: "succeeded", ms: 1200 },
        { stageId: "knowledge", status: "succeeded", ms: 800 },
      ],
      modelCalls: [],
    };
    const result = diagnoseRun({
      manifest: view([stage("compile")]),
      timing,
      edits: { count: 2, stages: ["knowledge", "knowledge"] },
    });
    expect(result.findings.map((finding) => finding.code)).toEqual(["edits", "slow-stage"]);
    expect(result.findings[1]?.title).toContain("compile（1.2s）");
    expect(result.findings[0]?.detail).toBe("knowledge");
  });

  it("缺 compile 产物算错误", () => {
    const result = diagnoseRun({ manifest: view([stage("direction")], "completed", {}) });
    expect(result.findings.find((finding) => finding.code === "no-compile")).toMatchObject({ severity: "error" });
  });
});
