import { describe, expect, it } from "vitest";
import { z } from "zod";
import { InMemoryArtifactStore, InMemoryCacheStore, InMemoryRunStore, defineStage, runPipeline } from "../src/index";

describe("run 状态策略", () => {
  it("增强失败可保留 completed", async () => {
    const stage = defineStage({
      id: "enhance",
      kind: "pure",
      contractVersion: "1",
      implementationVersion: "1",
      dependencies: [],
      input: z.any(),
      output: z.any(),
      capabilities: {},
      cache: { mode: "never", keyParts: [] },
      failure: { retryableCodes: [], maxAttempts: 1 },
      artifactKind: "enhance",
      artifactSchemaVersion: "enhance/1",
      bind: () => undefined,
      execute: async () => ({ status: "failed", failure: { code: "TEST", message: "boom", retryable: false } }),
    });

    const result = await runPipeline(
      { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() },
      { id: "w", version: "1", stages: [stage] },
      { seed: null, failureStatus: "completed" }
    );

    expect(result.manifest.status).toBe("completed");
    expect(result.manifest.stageRuns[0]).toMatchObject({ status: "failed" });
  });
});
