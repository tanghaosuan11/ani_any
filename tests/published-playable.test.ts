import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CompiledArtifact } from "@aniany/contracts";
import { FileArtifactStore, FilePlayableStore, FilePublicationStore, publishPlayable } from "@aniany/pipeline";
import { createPlayableRecord } from "@aniany/workflow/build";
import { listPublicationVersions, readPlayable, readPublishedPlayable, rollbackPlayable } from "../scripts/lib/publication";

const compiled: CompiledArtifact = {
  schemaVersion: "compiled-artifact/3",
  artifactId: "artifact-x",
  documentRevision: "doc",
  buildFingerprint: "fp",
  artifactHash: "playable-hash",
  playable: '{"duration":1}',
  ok: true,
  issues: [],
};

describe("读取已发布 Playable", () => {
  it("按当前指针和指定版本读取", async () => {
    const base = await mkdtemp(join(tmpdir(), "aniany-published-"));
    const dir = join(base, "r1");
    try {
      const artifacts = new FileArtifactStore(dir);
      const ref = await artifacts.put({
        kind: "compiled-artifact",
        schemaVersion: "compiled-artifact/3",
        producer: { stageId: "compile", contractVersion: "1", implementationVersion: "1", runId: "r1", stageRunId: "s1" },
        inputRefs: [],
        payload: compiled,
        diagnostics: [],
      });
      const playables = new FilePlayableStore(dir);
      const record = createPlayableRecord({ buildId: "b1", runId: "r1", artifact: compiled, artifactRef: ref });
      await playables.save(record);
      await publishPlayable(playables, new FilePublicationStore(dir), record.playableId, "2026-01-01T00:00:00.000Z");

      const second = { ...compiled, artifactId: "artifact-y", artifactHash: "playable-hash-2", playable: '{"duration":2}' };
      const ref2 = await artifacts.put({
        kind: "compiled-artifact",
        schemaVersion: "compiled-artifact/3",
        producer: { stageId: "compile", contractVersion: "1", implementationVersion: "1", runId: "r1", stageRunId: "s2" },
        inputRefs: [],
        payload: second,
        diagnostics: [],
      });
      const record2 = createPlayableRecord({ buildId: "b2", runId: "r1", artifact: second, artifactRef: ref2 });
      await playables.save(record2);
      await publishPlayable(playables, new FilePublicationStore(dir), record2.playableId, "2026-01-02T00:00:00.000Z");

      expect((await readPublishedPlayable("r1", base))?.playableId).toBe(record2.playableId);
      expect((await listPublicationVersions("r1", base)).map((version) => [version.playableId, version.current])).toEqual([
        [record2.playableId, true],
        [record.playableId, false],
      ]);

      await rollbackPlayable("r1", record.playableId, base, { publishedAt: "2026-01-03T00:00:00.000Z" });
      expect((await readPublishedPlayable("r1", base))?.playableId).toBe(record.playableId);
      expect((await listPublicationVersions("r1", base)).map((version) => [version.playableId, version.current])).toEqual([
        [record.playableId, true],
        [record2.playableId, false],
      ]);
      expect(await readPlayable("other", record.playableId, base)).toBeUndefined();
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});
