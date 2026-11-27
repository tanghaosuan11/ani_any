import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  InMemoryArtifactStore,
  InMemoryCacheStore,
  InMemoryRunStore,
  defineStage,
  runPipeline,
  type PipelineRunManifest,
  type PipelineRuntime,
  type RunStore,
} from "../src/index";

class RecordingRunStore implements RunStore {
  saves: PipelineRunManifest[] = [];

  constructor(private readonly inner = new InMemoryRunStore()) {}

  async save(manifest: PipelineRunManifest): Promise<void> {
    this.saves.push(JSON.parse(JSON.stringify(manifest)) as PipelineRunManifest);
    await this.inner.save(manifest);
  }

  async load(runId: string): Promise<PipelineRunManifest | undefined> {
    return this.inner.load(runId);
  }
}

function stage(id: string, deps: string[], exec: () => Promise<number> | number) {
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
    execute: async () => ({ status: "succeeded" as const, output: await exec(), diagnostics: [] }),
  });
}

describe("运行状态持久化", () => {
  it("每个阶段后保存运行状态", async () => {
    const runStore = new RecordingRunStore();
    const runtime: PipelineRuntime = {
      store: new InMemoryArtifactStore(),
      runStore,
      cacheStore: new InMemoryCacheStore(),
    };
    const workflow = {
      id: "w",
      version: "1",
      stages: [stage("a", [], () => 1), stage("b", ["a"], () => 2)],
    };

    const result = await runPipeline(runtime, workflow, { seed: null });
    expect(result.manifest.status).toBe("completed");
    expect(runStore.saves.some((m) => m.status === "running" && m.stageRuns.some((r) => r.stageId === "a" && r.status === "succeeded"))).toBe(true);
  });

  it("失败前的完成阶段已落盘", async () => {
    const runStore = new RecordingRunStore();
    const runtime: PipelineRuntime = {
      store: new InMemoryArtifactStore(),
      runStore,
      cacheStore: new InMemoryCacheStore(),
    };
    const failing = defineStage({
      ...stage("b", ["a"], () => 2),
      execute: async () => ({ status: "failed" as const, failure: { code: "TEST", message: "bad", retryable: false } }),
    });
    const workflow = { id: "w", version: "1", stages: [stage("a", [], () => 1), failing] };

    const result = await runPipeline(runtime, workflow, { seed: null });
    expect(result.manifest.status).toBe("failed");
    expect(runStore.saves.some((m) => m.stageRuns.some((r) => r.stageId === "a" && r.status === "succeeded"))).toBe(true);
  });

  it("从已保存的阶段恢复", async () => {
    const firstStore = new RecordingRunStore();
    const firstRuntime: PipelineRuntime = {
      store: new InMemoryArtifactStore(),
      runStore: firstStore,
      cacheStore: new InMemoryCacheStore(),
    };
    const workflow = { id: "w", version: "1", stages: [stage("a", [], () => 1), stage("b", ["a"], () => 2)] };

    await runPipeline(firstRuntime, workflow, { seed: null });
    const saved = firstStore.saves.find((m) => m.stageRuns.some((r) => r.stageId === "a" && r.status === "succeeded"))!;

    const secondStore = new InMemoryRunStore();
    await secondStore.save(saved);
    const secondRuntime: PipelineRuntime = {
      store: firstRuntime.store,
      runStore: secondStore,
      cacheStore: new InMemoryCacheStore(),
    };
    const result = await runPipeline(secondRuntime, workflow, { seed: null, resumeRunId: saved.runId });

    expect(result.manifest.stageRuns.find((r) => r.stageId === "a")).toMatchObject({ status: "skipped", skipReason: "resume" });
    expect(result.manifest.stageRuns.find((r) => r.stageId === "b")).toMatchObject({ status: "succeeded" });
  });
});
