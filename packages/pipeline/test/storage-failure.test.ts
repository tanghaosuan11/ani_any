import { describe, expect, it } from "vitest";
import { InMemoryArtifactStore, InMemoryCacheStore, InMemoryRunStore, runPipeline, type PipelineRunManifest, type RunStore } from "../src/index";

class FlakyRunStore implements RunStore {
  private first = true;
  constructor(private readonly inner = new InMemoryRunStore()) {}
  async save(manifest: PipelineRunManifest): Promise<void> {
    if (this.first) {
      this.first = false;
      throw new Error("disk full");
    }
    await this.inner.save(manifest);
  }
  async load(runId: string): Promise<PipelineRunManifest | undefined> {
    return this.inner.load(runId);
  }
}

describe("运行存储故障", () => {
  it("记为 run failure，不伪装成阶段失败", async () => {
    const result = await runPipeline(
      { store: new InMemoryArtifactStore(), runStore: new FlakyRunStore(), cacheStore: new InMemoryCacheStore() },
      { id: "w", version: "1", stages: [] },
      { seed: null }
    );
    expect(result.manifest.status).toBe("failed");
    expect(result.manifest.failure?.code).toBe("STORAGE_WRITE_FAILED");
    expect(result.manifest.stageRuns.some((run) => run.stageId === "pipeline")).toBe(false);
  });
});
