import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  InMemoryArtifactStore,
  InMemoryCacheStore,
  InMemoryRunStore,
  defineStage,
  recordModelUsage,
  runPipeline,
  type PipelineRuntime,
} from "../src/index";

function runtime(): PipelineRuntime {
  return { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
}

function stage(id: string, deps: string[], tokens: number) {
  return defineStage({
    id,
    kind: "pure" as const,
    contractVersion: "1",
    implementationVersion: "1",
    dependencies: deps.map((stageId) => ({ stageId, artifactKind: stageId, schemaVersion: `${stageId}/1` })),
    input: z.any(),
    output: z.number(),
    capabilities: {},
    cache: { mode: "never" as const, keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: id,
    artifactSchemaVersion: `${id}/1`,
    bind: () => undefined,
    execute: async () => {
      recordModelUsage({ inputTokens: tokens });
      return { status: "succeeded" as const, output: tokens, diagnostics: [] };
    },
  });
}

describe("模型 token 预算", () => {
  it("超过总预算后停止下游", async () => {
    const result = await runPipeline(
      runtime(),
      { id: "w", version: "1", stages: [stage("a", [], 10), stage("b", ["a"], 1)] },
      { seed: null, budget: { maxTokens: 5 } }
    );

    expect(result.manifest.status).toBe("failed");
    expect(result.manifest.failure).toMatchObject({ code: "BUDGET_EXCEEDED" });
    expect(result.manifest.stageRuns.find((run) => run.stageId === "a")?.usage).toMatchObject({ inputTokens: 10 });
    expect(result.manifest.stageRuns.some((run) => run.stageId === "b")).toBe(false);
  });

  it("超过阶段预算后停止", async () => {
    const result = await runPipeline(
      runtime(),
      { id: "w", version: "1", stages: [stage("a", [], 10), stage("b", ["a"], 1)] },
      { seed: null, budget: { maxStageTokens: { a: 5 } } }
    );

    expect(result.manifest.status).toBe("failed");
    expect(result.manifest.stageRuns.some((run) => run.stageId === "b")).toBe(false);
  });

  it("预算内正常完成", async () => {
    const result = await runPipeline(
      runtime(),
      { id: "w", version: "1", stages: [stage("a", [], 2), stage("b", ["a"], 3)] },
      { seed: null, budget: { maxTokens: 5 } }
    );

    expect(result.manifest.status).toBe("completed");
    expect(result.manifest.usage).toEqual({ inputTokens: 5, outputTokens: 0, reasoningTokens: 0 });
  });
});
