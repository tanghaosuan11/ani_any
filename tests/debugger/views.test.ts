import { describe, expect, it } from "vitest";
import type { ArtifactEnvelope } from "@aniany/contracts";
import { renderStageView } from "@aniany/debug-core";
import type { StageDetail, StageRunView } from "@aniany/debug-contracts";

function stageRun(stageId: string): StageRunView {
  return {
    stageId,
    stageRunId: `${stageId}-run`,
    status: "succeeded",
    contractVersion: "1",
    inputRefs: [],
    attempts: 1,
    repairs: 0,
    startedAt: "2026-11-14T00:00:00.000Z",
  };
}

function envelope(kind: string, payload: unknown, diagnostics: ArtifactEnvelope<unknown>["diagnostics"] = []): ArtifactEnvelope<unknown> {
  return {
    kind,
    schemaVersion: `${kind}/1`,
    producer: {
      stageId: kind,
      contractVersion: "1",
      implementationVersion: "1",
      runId: "run",
      stageRunId: "stage-run",
    },
    inputRefs: [],
    payload,
    diagnostics,
  };
}

function detail(kind: string, payload: unknown, diagnostics: ArtifactEnvelope<unknown>["diagnostics"] = []): StageDetail {
  return {
    stageId: kind,
    stageRun: stageRun(kind),
    envelope: envelope(kind, payload, diagnostics),
    inputs: [],
  };
}

describe("阶段通用视图", () => {
  it("knowledge 显示摘要与诊断", () => {
    const view = renderStageView(
      detail(
        "knowledge-pack",
        {
          id: "kp",
          frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
          modelProvenance: { provider: "p", model: "m", promptVersion: "1" },
          concepts: [
            { id: "c1", term: "甲" },
            { id: "c2", term: "乙" },
          ],
          claims: [
            { id: "a", text: "A", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
            { id: "b", text: "B", evidenceRefs: [], confidence: "low", verification: "unverified", modality: "text" },
          ],
          relations: [{ id: "r1", kind: "causes", fromRef: "c1", toRef: "c2" }],
          uncertainties: [{ id: "u1", note: "不确定", severity: "info" }],
          conclusion: { answer: "B" },
          diagnostics: [{ code: "KNOWLEDGE_LOW_CONFIDENCE", severity: "warning", message: "low" }],
        },
        [{ code: "ENVELOPE_NOTE", severity: "info", message: "note" }]
      )
    );

    expect(view.summary).toEqual(
      expect.arrayContaining([
        { label: "概念", value: "2" },
        { label: "主张", value: "2" },
        { label: "主张核验", value: "verified 1 / unverified 1" },
        { label: "关系", value: "1" },
        { label: "结论", value: "B" },
      ])
    );
    expect(view.blocks.some((block) => block.kind === "table" && block.title === "主张")).toBe(true);
    expect(view.diagnostics.map((item) => item.code)).toEqual(["ENVELOPE_NOTE", "KNOWLEDGE_LOW_CONFIDENCE"]);
  });

  it("未知 kind 退回通用摘要", () => {
    const view = renderStageView(detail("future-stage", { a: 1, b: "x" }));
    expect(view.summary).toEqual(
      expect.arrayContaining([
        { label: "顶层字段", value: "2" },
      ])
    );
    expect(view.raw).toEqual({ a: 1, b: "x" });
  });

  it("payload 是数组时也能给摘要", () => {
    const view = renderStageView(detail("future-list", [1, 2, 3]));
    expect(view.summary).toContainEqual({ label: "条目", value: "3" });
  });

  it("没有 envelope 时返回 null", () => {
    const view = renderStageView({ stageId: "x", stageRun: stageRun("x"), inputs: [] });
    expect(view.raw).toBeNull();
    expect(view.diagnostics).toEqual([]);
  });

  it("coverage trace 的计数直接可用", () => {
    const view = renderStageView(
      detail("coverage-report", {
        status: "fail",
        coverage: { steps: [{}, {}], unmatchedBeats: ["b1"], unresolvedNodes: [] },
        diagnostics: [{ code: "COVERAGE_MISSING_STEP", severity: "error", message: "missing" }],
      })
    );
    expect(view.summary).toEqual(
      expect.arrayContaining([
        { label: "状态", value: "fail" },
        { label: "步骤", value: "2" },
        { label: "未匹配 beat", value: "1" },
      ])
    );
  });

  it("coverage：步骤追踪表 + 未匹配列表", () => {
    const view = renderStageView(
      detail("coverage-report", {
        status: "pass",
        coverage: {
          steps: [{ stepRef: "s1", beats: ["b1"], nodes: ["n1"], semanticRefs: ["c1"] }],
          unmatchedBeats: ["b9"],
          unresolvedNodes: [],
        },
      })
    );
    expect(view.blocks[0]).toEqual(
      expect.objectContaining({
        kind: "table",
        title: "步骤覆盖",
        rows: [["s1", "b1", "n1", "c1"]],
      })
    );
    expect(view.blocks.some((block) => block.kind === "list" && block.title === "未匹配 beat")).toBe(true);
  });

  it("verification 显示 check 汇总", () => {
    const view = renderStageView(
      detail("verification-report", {
        checks: {
          totalClaims: 3,
          unverified: ["c2"],
          conflicting: [],
          unknownClaimRefs: [],
          uncertainNarrated: [{ beatId: "b1", claimId: "c2", verification: "unverified" }],
          unbackedSteps: [],
          conclusionConfidence: "medium",
        },
      })
    );
    expect(view.blocks.some((block) => block.kind === "table" && block.title === "汇总")).toBe(true);
    expect(view.blocks.some((block) => block.kind === "table" && block.title === "讲了但不确定的主张")).toBe(true);
    expect(view.blocks.some((block) => block.kind === "list" && block.title === "未核实")).toBe(true);
  });

  it("schema 不匹配时加诊断", () => {
    const view = renderStageView(detail("knowledge-pack", { nope: true }));
    expect(view.diagnostics.map((item) => item.code)).toContain("DEBUG_VIEW_FALLBACK");
    expect(view.raw).toEqual({ nope: true });
  });

  it("figure-plan 每个任务一张图", () => {
    const view = renderStageView(
      detail("figure-plan-bundle", {
        schemaVersion: "figure-plan-bundle/1",
        id: "fig",
        domain: "test",
        plans: [
          {
            plan: {
              schemaVersion: "figure-plan/1",
              domain: "test",
              archetype: "schematic",
              entities: [
                { id: "a", label: "A" },
                { id: "b", symbol: "B" },
              ],
              relations: [{ id: "r", from: { entity: "a" }, to: { entity: "b" }, kind: "link" }],
            },
          },
        ],
      })
    );
    const graph = view.blocks.find((block) => block.kind === "graph");
    expect(graph).toEqual(
      expect.objectContaining({
        kind: "graph",
        nodes: [expect.objectContaining({ id: "a", label: "A" }), expect.objectContaining({ id: "b", label: "B" })],
        edges: [expect.objectContaining({ from: "a", to: "b" })],
      })
    );
  });

  it("scenario：列/实体/关系/分批出现", () => {
    const view = renderStageView(
      detail("scenario-bundle", {
        schemaVersion: "scenario-bundle/1",
        id: "sc",
        panels: [
          {
            stepRef: "s1",
            visual: {
              columns: [{ id: "c1", title: "角色", entities: ["e1"] }],
              entities: [{ id: "e1", kind: "person", label: "甲" }],
              relations: [{ id: "r1", from: "e1", to: "e1", label: "自指" }],
              tags: [{ id: "t1", entity: "e1", text: "未通知" }],
              marks: [{ id: "m1", entity: "e1", kind: "cross" }],
            },
            reveal: [["e1"], ["t1"]],
          },
        ],
      })
    );
    const scenario = view.blocks.find((block) => block.kind === "scenario");
    expect(scenario).toEqual(
      expect.objectContaining({
        kind: "scenario",
        columns: [expect.objectContaining({ title: "角色", entities: [expect.objectContaining({ label: "甲" })] })],
        reveal: [["甲"], ["甲：未通知"]],
      })
    );
  });

  it("flow-plan：节点和边进图", () => {
    const view = renderStageView(
      detail("flow-plan", {
        schemaVersion: "flow-plan/1",
        id: "flow",
        chart: {
          nodes: [
            { id: "n1", kind: "given", text: "已知", stepRef: "s1" },
            { id: "n2", kind: "result", text: "答案", stepRef: "s2" },
          ],
          edges: [{ id: "e1", from: "n1", to: "n2", label: "所以" }],
        },
      })
    );
    const graph = view.blocks.find((block) => block.kind === "graph");
    expect(graph).toEqual(
      expect.objectContaining({
        kind: "graph",
        nodes: [expect.objectContaining({ id: "n1", label: "已知" }), expect.objectContaining({ id: "n2", label: "答案" })],
        edges: [expect.objectContaining({ from: "n1", to: "n2", label: "所以" })],
      })
    );
  });
});
