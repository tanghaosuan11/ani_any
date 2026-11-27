import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ContentModel, DirectionPolicy } from "@aniany/contracts";
import { planDirected } from "@aniany/authoring";
import { compareGrouping, planLayoutOf, runB1Experiment } from "../../scripts/lib/director-experiment";

const bases: string[] = [];
const capability: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap-test",
  targetProfile: "test",
  visual: [],
  interaction: [],
  contentHash: "x",
};
const policy: DirectionPolicy = { id: "test-policy", version: "1", objectScenes: false };

function model(): ContentModel {
  return {
    schemaVersion: "content-model/1",
    id: "cm-b1",
    kind: "narrative",
    frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
    sourceRefs: [],
    entities: [],
    claims: [],
    relations: [],
    steps: [
      { id: "s-given", kind: "given" },
      { id: "s-text", kind: "reason", description: "文字解释" },
      { id: "s-formula", kind: "reason", description: "公式解释", formula: "x = 1" },
      { id: "s-conclusion", kind: "conclusion", description: "结论" },
    ],
    material: [{ id: "m1", kind: "stem", text: "原题" }],
    sections: [],
    assumptions: [],
    uncertainties: [],
  };
}

function baselineDir(): string {
  const base = mkdtempSync(join(tmpdir(), "aniany-b1-"));
  bases.push(base);
  const runId = "run-b1";
  const runDir = join(base, runId);
  mkdirSync(join(runDir, "artifacts"), { recursive: true });
  mkdirSync(join(runDir, "runs"), { recursive: true });
  const contentModel = model();
  const plan = planDirected({ contentModel, capability, frame: contentModel.frame, policy }).plan;
  writeFileSync(join(runDir, "artifacts", "cm.json"), JSON.stringify({ payload: contentModel }), "utf-8");
  writeFileSync(join(runDir, "artifacts", "dp.json"), JSON.stringify({ payload: plan }), "utf-8");
  writeFileSync(
    join(runDir, "runs", `${runId}.json`),
    JSON.stringify({ outputs: { "content-model": { contentHash: "cm" }, direction: { contentHash: "dp" } } }),
    "utf-8"
  );
  writeFileSync(join(runDir, "meta.json"), JSON.stringify({ question: "合成题", domain: "general" }), "utf-8");
  writeFileSync(
    join(base, "manifest.json"),
    JSON.stringify({
      schemaVersion: "director-baseline/2",
      createdAt: "",
      sourceDir: "",
      runs: [{ runId, question: "合成题", versions: {}, artifacts: {}, mustExplain: [], replay: { domain: "general", capability, policy } }],
    }),
    "utf-8"
  );
  return base;
}

afterAll(() => {
  for (const base of bases) rmSync(base, { recursive: true, force: true });
});

describe("B1 分组对照", () => {
  it("统计幕数与移动 Step", () => {
    const comparison = compareGrouping(model(), capability, policy);
    expect(comparison.layout.default.scenes).toBe(1);
    expect(comparison.layout.experiment.scenes).toBeGreaterThan(1);
    expect(comparison.movedSteps).toBeGreaterThan(0);
    expect(comparison.beatsAligned).toBe(true);
  });

  it("冻结输入重放与记录一致", async () => {
    const report = await runB1Experiment(baselineDir());
    expect(report.runs[0]).toMatchObject({ runId: "run-b1", replay: "match", replaySource: "frozen" });
  });

  it("B1 对照重放 Composition", async () => {
    const report = await runB1Experiment(baselineDir());
    expect(report.runs[0]?.composition.default.ok).toBe(true);
    expect(report.runs[0]?.composition.experiment.ok).toBe(true);
  });

  it("非 baseline 目录报错", async () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-b1-bad-"));
    bases.push(base);
    await expect(runB1Experiment(base)).rejects.toThrow("不是 director-baseline");
  });

  it("空计划布局为 0", () => {
    expect(planLayoutOf({ schemaVersion: "direction-plan/1", id: "x", contentModelRef: "c", scenes: [], diagnostics: [] })).toEqual({
      scenes: 0,
      beats: 0,
      singleBeatScenes: 0,
      maxSceneBeats: 0,
    });
  });
});
