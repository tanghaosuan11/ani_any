import { describe, expect, it } from "vitest";
import { aggregateFixtureStages, diffFixtureStages, fixtureSummaryMarkdown, summarizeFixtureResults } from "@aniany/debug-core";
import type { FixtureVerifySummary } from "@aniany/debug-contracts";

const summary: FixtureVerifySummary = {
  total: 3,
  changed: 2,
  failed: 1,
  results: [
    {
      runId: "run-a",
      question: "甲",
      ok: true,
      changed: [
        { stageId: "direction", kind: "changed", before: "d1", after: "d2" },
        { stageId: "compile", kind: "changed", before: "c1", after: "c2" },
      ],
    },
    {
      runId: "run-b",
      question: "乙",
      ok: true,
      changed: [{ stageId: "direction", kind: "added", before: undefined, after: "e2" }],
    },
    { runId: "run-c", question: "丙", ok: false, failedStageId: "compile", error: "模型输出不合法", changed: [] },
  ],
};

describe("fixture 回归聚合", () => {
  it("按阶段聚合按影响面排序", () => {
    const aggregates = aggregateFixtureStages(summary);
    expect(aggregates.map((item) => item.stageId)).toEqual(["direction", "compile"]);
    expect(aggregates[0]).toMatchObject({ fixtures: 2, total: 3, changed: 1, added: 1 });
    expect(aggregates[0]?.details.map((detail) => detail.runId)).toEqual(["run-a", "run-b"]);
  });

  it("两次验证对比修复与新增", () => {
    const next: FixtureVerifySummary = {
      total: 3,
      changed: 1,
      failed: 0,
      results: [
        { runId: "run-a", question: "甲", ok: true, changed: [{ stageId: "composition", kind: "changed", before: "x", after: "y" }] },
      ],
    };
    expect(diffFixtureStages(summary, next)).toEqual({
      fixed: ["compile", "direction"],
      appeared: ["composition"],
      persists: [],
    });
  });

  it("markdown 摘要含阶段与失败行", () => {
    const markdown = fixtureSummaryMarkdown(summary);
    expect(markdown).toContain("fixture 回归：3 条，2 条有变化，1 条失败");
    expect(markdown).toContain("- direction: 2/3（1 hash / 1 新增）");
    expect(markdown).toContain("失败 run-c @ compile：模型输出不合法");
  });

  it("部分结果也能汇总计数", () => {
    expect(summarizeFixtureResults(summary.results.slice(0, 2))).toMatchObject({ total: 2, changed: 2, failed: 0 });
    expect(summarizeFixtureResults([])).toMatchObject({ total: 0, changed: 0, failed: 0 });
  });
});
