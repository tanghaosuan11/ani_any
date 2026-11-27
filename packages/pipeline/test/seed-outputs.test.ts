import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  InMemoryArtifactStore,
  InMemoryCacheStore,
  InMemoryRunStore,
  defineStage,
  runPipeline,
} from "../src/index";

describe("Build 预置输入", () => {
  it("seedOutputs 注入上游依赖", async () => {
    const store = new InMemoryArtifactStore();
    const a = await store.put({
      kind: "a",
      schemaVersion: "a/1",
      producer: { stageId: "a", contractVersion: "1", implementationVersion: "1", runId: "origin", stageRunId: "a-1" },
      inputRefs: [],
      payload: 5,
      diagnostics: [],
    });
    const b = defineStage({
      id: "b",
      kind: "pure" as const,
      contractVersion: "1",
      implementationVersion: "1",
      dependencies: [{ stageId: "a", artifactKind: "a", schemaVersion: "a/1" }],
      input: z.any(),
      output: z.number(),
      capabilities: {},
      cache: { mode: "never" as const, keyParts: [] },
      failure: { retryableCodes: [], maxAttempts: 1 },
      artifactKind: "b",
      artifactSchemaVersion: "b/1",
      bind: (ports) => ports.deps["a"],
      execute: async (_ctx, input) => ({ status: "succeeded" as const, output: input as number, diagnostics: [] }),
    });

    const runtime = { store, runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
    const result = await runPipeline(runtime, { id: "build", version: "1", stages: [b] }, { seed: null, seedOutputs: { a } });

    expect(result.manifest.status).toBe("completed");
    expect(result.manifest.stageRuns.map((run) => run.stageId)).toEqual(["b"]);
    expect((await store.read(result.outputs["b"]!)).payload).toBe(5);
  });
});
