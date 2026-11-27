import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CompiledArtifact } from "@aniany/contracts";
import { FileArtifactStore, FilePlayableStore, FilePublicationStore, publishPlayable } from "@aniany/pipeline";
import { createPlayableRecord } from "@aniany/workflow/build";
import { prunePublications } from "../scripts/lib/publication-gc";
import { listPublicationVersions, readPublishedPlayable, rollbackPlayable } from "../scripts/lib/publication";

function artifact(id: string): CompiledArtifact {
  return {
    schemaVersion: "compiled-artifact/3",
    artifactId: `artifact-${id}`,
    documentRevision: "doc",
    buildFingerprint: "fp",
    artifactHash: `hash-${id}`,
    playable: `{"duration":${id}}`,
    ok: true,
    issues: [],
  };
}

describe("发布版本 GC", () => {
  it("保留当前与最近版本", async () => {
    const base = await mkdtemp(join(tmpdir(), "aniany-gc-"));
    const dir = join(base, "r1");
    try {
      const artifacts = new FileArtifactStore(dir);
      const playables = new FilePlayableStore(dir);
      const publications = new FilePublicationStore(dir);
      const refs = [];
      for (const id of ["1", "2", "3", "4"]) {
        const compiled = artifact(id);
        const ref = await artifacts.put({
          kind: "compiled-artifact",
          schemaVersion: "compiled-artifact/3",
          producer: { stageId: "compile", contractVersion: "1", implementationVersion: "1", runId: "r1", stageRunId: `s-${id}` },
          inputRefs: [],
          payload: compiled,
          diagnostics: [],
        });
        refs.push(ref);
        const record = createPlayableRecord({ buildId: `b-${id}`, runId: "r1", artifact: compiled, artifactRef: ref });
        await playables.save(record);
        await publishPlayable(playables, publications, record.playableId, `2026-01-0${id}T00:00:00.000Z`);
      }

      const result = await prunePublications("r1", base, 2);
      expect(result.removed).toHaveLength(2);
      expect((await listPublicationVersions("r1", base)).map((version) => version.playableId)).toEqual(["artifact-4", "artifact-3"]);
      await expect(artifacts.read(refs[0]!)).rejects.toThrow();
      await expect(artifacts.read(refs[1]!)).rejects.toThrow();
      await expect(artifacts.read(refs[2]!)).resolves.toBeDefined();
      expect((await readPublishedPlayable("r1", base))?.playableId).toBe("artifact-4");

      await rollbackPlayable("r1", "artifact-3", base, { publishedAt: "2026-01-05T00:00:00.000Z" });
      expect((await readPublishedPlayable("r1", base))?.playableId).toBe("artifact-3");
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});
