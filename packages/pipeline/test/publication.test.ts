import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ArtifactRef } from "@aniany/contracts";
import {
  FilePlayableStore,
  FilePublicationStore,
  InMemoryPlayableStore,
  InMemoryPublicationStore,
  publishPlayable,
  type PlayableRecord,
} from "../src/index";

const ref: ArtifactRef = {
  kind: "compiled-artifact",
  schemaVersion: "compiled-artifact/3",
  contentHash: "h",
  storageKey: "compiled-artifact/h",
  producerStageId: "compile",
};

function playable(id: string, buildId: string): PlayableRecord {
  return {
    playableId: id,
    buildId,
    runId: "r1",
    artifactRef: { ...ref, contentHash: id },
    contentHash: id,
    schemaVersion: "compiled-artifact/3",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("Playable 发布", () => {
  it("切换当前版本并保留历史", async () => {
    const playables = new InMemoryPlayableStore();
    const publications = new InMemoryPublicationStore();
    await playables.save(playable("v1", "b1"));
    await playables.save(playable("v2", "b2"));

    await publishPlayable(playables, publications, "v1", "2026-01-01T00:00:00.000Z");
    await publishPlayable(playables, publications, "v2", "2026-01-02T00:00:00.000Z");

    expect((await publications.current("r1"))?.playableId).toBe("v2");
    expect((await publications.history("r1")).map((record) => record.playableId)).toEqual(["v1", "v2"]);
  });

  it("缺失的 Playable 不能发布", async () => {
    await expect(publishPlayable(new InMemoryPlayableStore(), new InMemoryPublicationStore(), "missing")).rejects.toThrow("不存在");
  });

  it("文件存储保留旧 Playable", async () => {
    const dir = await mkdtemp(join(tmpdir(), "aniany-publish-"));
    try {
      const playables = new FilePlayableStore(dir);
      const publications = new FilePublicationStore(dir);
      await playables.save(playable("v1", "b1"));
      await playables.save(playable("v2", "b2"));

      await publishPlayable(playables, publications, "v1", "2026-01-01T00:00:00.000Z");
      await publishPlayable(playables, publications, "v2", "2026-01-02T00:00:00.000Z");

      expect((await publications.current("r1"))?.playableId).toBe("v2");
      expect((await publications.history("r1")).map((record) => record.playableId)).toEqual(["v1", "v2"]);
      expect(await playables.get("v1")).toBeDefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
