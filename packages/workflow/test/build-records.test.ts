import { describe, expect, it } from "vitest";
import type { ArtifactEnvelope, ArtifactRef, CompiledArtifact } from "@aniany/contracts";
import { InMemoryArtifactStore } from "@aniany/pipeline";
import { resolveVisualEnvironment } from "@aniany/authoring";
import { generalCapabilities, generalCatalog, generalComponents, generalCompileSettings } from "@aniany/domains/profiles";
import { createBuildInputSnapshot, createPlayableRecord, createStagingBuildWorkflow } from "../src/build";

const environment = {
  componentSnapshotId: "cs",
  componentFingerprint: "h",
  domainPackId: "general",
  domainPackVersion: "1",
  compileSettingsId: "settings-h",
};
const versions = {
  workflow: "authoring/1",
  contract: "1",
  implementation: "1",
  componentSnapshot: "h",
  domainPack: "general/1",
};

async function put(store: InMemoryArtifactStore, stageId: string, runId = "r1"): Promise<ArtifactRef> {
  const envelope: ArtifactEnvelope<unknown> = {
    kind: stageId,
    schemaVersion: `${stageId}/1`,
    producer: { stageId, contractVersion: "1", implementationVersion: "1", runId, stageRunId: `${stageId}-1` },
    inputRefs: [],
    payload: {},
    diagnostics: [],
  };
  return store.put(envelope);
}

describe("Build 输入快照", () => {
  it("同一输入生成同一 buildId", async () => {
    const store = new InMemoryArtifactStore();
    const contentModel = await put(store, "content-model");
    const direction = await put(store, "direction");
    const input = { store, runId: "r1", contentModel, direction, environment, versions };

    expect((await createBuildInputSnapshot(input)).buildId).toBe((await createBuildInputSnapshot(input)).buildId);
  });

  it("新增增强会改变 buildId", async () => {
    const store = new InMemoryArtifactStore();
    const contentModel = await put(store, "content-model");
    const direction = await put(store, "direction");
    const figurePlan = await put(store, "figure-plan");

    const first = await createBuildInputSnapshot({ store, runId: "r1", contentModel, direction, environment, versions });
    const second = await createBuildInputSnapshot({
      store,
      runId: "r1",
      contentModel,
      direction,
      enhancements: { figurePlan },
      environment,
      versions,
    });
    expect(second.buildId).not.toBe(first.buildId);
  });

  it("拒绝跨 run 的产物", async () => {
    const store = new InMemoryArtifactStore();
    const contentModel = await put(store, "content-model", "other");
    const direction = await put(store, "direction");

    await expect(createBuildInputSnapshot({ store, runId: "r1", contentModel, direction, environment, versions })).rejects.toThrow(
      "不是 r1"
    );
  });

  it("拒绝 ref 合同与产物不一致", async () => {
    const store = new InMemoryArtifactStore();
    const contentModel = await put(store, "content-model");
    const direction = await put(store, "direction");

    await expect(
      createBuildInputSnapshot({
        store,
        runId: "r1",
        contentModel,
        direction: { ...direction, schemaVersion: "wrong/1" },
        environment,
        versions,
      })
    ).rejects.toThrow("合同");
  });

  it("拒绝阶段不匹配的产物", async () => {
    const store = new InMemoryArtifactStore();
    const contentModel = await put(store, "content-model");
    const direction = await put(store, "content-model");

    await expect(createBuildInputSnapshot({ store, runId: "r1", contentModel, direction, environment, versions })).rejects.toThrow(
      "由阶段"
    );
  });
  it("新路径快照记录 lesson-script 与物料", async () => {
    const store = new InMemoryArtifactStore();
    const contentModel = await put(store, "content-model");
    const lessonScript = await put(store, "lesson-script");
    const flowMaterial = await put(store, "flow-material");
    const snapshot = await createBuildInputSnapshot({
      store,
      runId: "r1",
      contentModel,
      lessonScript,
      materials: { flowMaterial },
      stagingMode: "scene-staging",
      environment,
      versions: { ...versions, contract: "build/2" },
    });
    expect(snapshot).toMatchObject({ lessonScript, stagingMode: "scene-staging", materials: { flowMaterial } });
    expect(snapshot.direction).toBeUndefined();
  });

  it("新路径缺 lesson-script 报错", async () => {
    const store = new InMemoryArtifactStore();
    const contentModel = await put(store, "content-model");
    await expect(
      createBuildInputSnapshot({ store, runId: "r1", contentModel, stagingMode: "scene-staging", environment, versions })
    ).rejects.toThrow("lesson-script");
  });

  it("staging build 只跑 staging 链路", () => {
    const environment = resolveVisualEnvironment({
      catalog: generalCatalog,
      components: generalComponents,
      capability: generalCapabilities,
    });
    const workflow = createStagingBuildWorkflow({
      staging: { environment, components: generalComponents },
      compile: generalCompileSettings(),
    });
    expect(workflow.stages.map((stage) => stage.id)).toEqual(["staging", "compile", "coverage"]);
  });
});

describe("Playable 记录", () => {
  const artifact: CompiledArtifact = {
    schemaVersion: "compiled-artifact/3",
    artifactId: "artifact-x",
    documentRevision: "doc",
    buildFingerprint: "fp",
    artifactHash: "hash",
    playable: "{}",
    ok: true,
    issues: [],
  };

  it("从编译产物生成记录", () => {
    const record = createPlayableRecord({
      buildId: "build-1",
      runId: "r1",
      artifact,
      artifactRef: { kind: "compiled-artifact", schemaVersion: "compiled-artifact/3", contentHash: "artifact-envelope", storageKey: "compiled-artifact/artifact-envelope", producerStageId: "compile" },
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(record).toMatchObject({ playableId: "artifact-x", buildId: "build-1", contentHash: "hash", schemaVersion: "compiled-artifact/3" });
  });

  it("非编译产物时拒绝", () => {
    expect(() =>
      createPlayableRecord({
        buildId: "build-1",
        runId: "r1",
        artifact,
        artifactRef: { kind: "scene-representation", schemaVersion: "scene-representation/2", contentHash: "other", storageKey: "scene-representation/other", producerStageId: "composition" },
      })
    ).toThrow("不是编译产物");
  });
});
