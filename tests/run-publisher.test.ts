import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CompiledArtifact } from "@aniany/contracts";
import {
  InMemoryArtifactStore,
  InMemoryBuildSnapshotStore,
  InMemoryCacheStore,
  InMemoryPlayableStore,
  InMemoryPublicationStore,
  InMemoryRunStore,
  type PublicationRecord,
  type PublicationStore,
} from "@aniany/pipeline";
import type { GenerationTiming } from "../scripts/lib/generation-timing";
import type { OpenedRun } from "../scripts/lib/run-artifacts";
import { publishRun } from "../scripts/lib/run-publisher";
import type { RunResult } from "@aniany/pipeline";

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

class FailingPublicationStore implements PublicationStore {
  async publish(_record: PublicationRecord): Promise<void> {
    throw new Error("pointer down");
  }
  async current(): Promise<PublicationRecord | undefined> {
    return undefined;
  }
  async history(): Promise<PublicationRecord[]> {
    return [];
  }
}

const timing: GenerationTiming = { totalMs: 1, stages: [], modelCalls: [], tokens: { input: 0, output: 0, reasoning: 0 } };

async function setup(publications: PublicationStore) {
  const baseDir = mkdtempSync(join(tmpdir(), "aniany-publisher-"));
  const artifacts = new InMemoryArtifactStore();
  const compileRef = await artifacts.put({
    kind: "compiled-artifact",
    schemaVersion: "compiled-artifact/3",
    producer: { stageId: "compile", contractVersion: "1", implementationVersion: "1", runId: "r1", stageRunId: "s1" },
    inputRefs: [],
    payload: compiled,
    diagnostics: [],
  });
  const result: RunResult = {
    manifest: {
      runId: "r1",
      workflowId: "w",
      workflowVersion: "1",
      status: "completed",
      seedHash: "s",
      stageRuns: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      outputs: { compile: compileRef },
    },
    outputs: { compile: compileRef },
  };
  const opened: OpenedRun = {
    outDir: join(baseDir, "r1"),
    baseDir,
    runtime: { store: artifacts, runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() },
    artifacts,
    buildSnapshots: new InMemoryBuildSnapshotStore(),
    playables: new InMemoryPlayableStore(),
    publications,
  };
  const input = {
    runId: "r1",
    opened,
    result,
    identity: { source: "player" as const, question: "q", createdAt: "2026-01-01T00:00:00.000Z", timing },
    accepted: { playable: compiled.playable, compiled, compileRef },
    snapshot: {
      buildId: "b1",
      runId: "r1",
      contentModel: compileRef,
      direction: compileRef,
      environment: {
        componentSnapshotId: "cs",
        componentFingerprint: "h",
        domainPackId: "general",
        domainPackVersion: "1",
        compileSettingsId: "settings",
      },
      versions: { workflow: "w/1", contract: "build/1", implementation: "1", componentSnapshot: "h", domainPack: "general/1" },
    },
  } satisfies Parameters<typeof publishRun>[0];
  return { baseDir, input };
}

describe("RunPublisher", () => {
  it("成功切换发布指针", async () => {
    const { baseDir, input } = await setup(new InMemoryPublicationStore());
    try {
      const published = await publishRun(input);
      expect(published.commit).toBe("published");
      expect(published.buildId).toBe("b1");
      expect(published.meta.publish).toMatchObject({ commit: "published" });
      expect((await input.opened.publications.current("r1"))?.playableId).toBe(published.playableId);

      const metaOnly = await publishRun({ ...input, record: false });
      expect(metaOnly.meta.publish).toMatchObject({ commit: "published" });
    } finally {
      rmSync(baseDir, { recursive: true, force: true });
    }
  });

  it("指针失败时只写 buildError", async () => {
    const { baseDir, input } = await setup(new FailingPublicationStore());
    try {
      const published = await publishRun(input);
      expect(published.commit).toBe("pointer-failed");
      expect(published.buildError).toContain("pointer down");
      expect(published.playableId).toBeDefined();
      expect(published.meta.publish).toMatchObject({ commit: "pointer-failed", error: "pointer down" });
    } finally {
      rmSync(baseDir, { recursive: true, force: true });
    }
  });
});
