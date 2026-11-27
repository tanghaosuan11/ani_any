import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ArtifactRef } from "@aniany/contracts";
import { FileBuildSnapshotStore, FilePlayableStore, type BuildInputSnapshot, type PlayableRecord } from "../src/index";

const ref: ArtifactRef = {
  kind: "compiled-artifact",
  schemaVersion: "compiled-artifact/3",
  contentHash: "h",
  storageKey: "compiled-artifact/h",
  producerStageId: "compile",
};

const snapshot: BuildInputSnapshot = {
  buildId: "build-1",
  runId: "r1",
  contentModel: { ...ref, kind: "content-model", producerStageId: "content-model" },
  direction: { ...ref, kind: "direction-plan", producerStageId: "direction" },
  environment: { componentSnapshotId: "cs", componentFingerprint: "h", domainPackId: "general", domainPackVersion: "1" },
  versions: { workflow: "w/1", contract: "1", implementation: "1", componentSnapshot: "h", domainPack: "general/1" },
};

const record: PlayableRecord = {
  playableId: "artifact-1",
  buildId: "build-1",
  runId: "r1",
  artifactRef: ref,
  contentHash: "h",
  schemaVersion: "compiled-artifact/3",
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("Build / Playable 存储", () => {
  it("读写 Build 快照", async () => {
    const dir = await mkdtemp(join(tmpdir(), "aniany-build-"));
    try {
      const store = new FileBuildSnapshotStore(dir);
      await store.save(snapshot);
      expect(await store.get("build-1")).toEqual(snapshot);
      expect(await store.get("missing")).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("读写 Playable 记录", async () => {
    const dir = await mkdtemp(join(tmpdir(), "aniany-playable-"));
    try {
      const store = new FilePlayableStore(dir);
      await store.save(record);
      expect(await store.get("artifact-1")).toEqual(record);
      expect(await store.get("missing")).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
