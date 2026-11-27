import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FileRunStore, type PipelineRunManifest, type StageRunRecord } from "../src/index";

function manifest(stageRun: StageRunRecord): PipelineRunManifest {
  return {
    runId: "r1",
    workflowId: "w",
    workflowVersion: "1",
    status: "running",
    seedHash: "s",
    stageRuns: [stageRun],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    outputs: {},
  };
}

function stageRun(id: string, outputRef?: StageRunRecord["outputRef"]): StageRunRecord {
  return {
    stageId: id,
    stageRunId: id,
    status: "succeeded",
    contractVersion: "1",
    inputRefs: [],
    ...(outputRef ? { outputRef } : {}),
    attempts: 1,
    repairs: 0,
    startedAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("文件运行记录", () => {
  it("保留每次阶段执行", async () => {
    const dir = await mkdtemp(join(tmpdir(), "aniany-run-"));
    try {
      const store = new FileRunStore(dir);
      await store.save(manifest(stageRun("a")));
      await store.save(manifest(stageRun("b")));

      const files = (await readdir(join(dir, "stage-runs", "r1"))).filter((file) => file.endsWith(".json"));
      expect(files.sort()).toEqual(["a.json", "b.json"]);
      expect((await store.load("r1"))?.stageRuns[0]?.stageId).toBe("b");
      expect((await store.listStageRuns("r1")).map((run) => run.stageId)).toEqual(["a", "b"]);
      expect(await store.listStageRuns("other")).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("从 sidecar 恢复投影", async () => {
    const dir = await mkdtemp(join(tmpdir(), "aniany-run-"));
    try {
      const store = new FileRunStore(dir);
      await store.save(manifest(stageRun("a")));

      const ref = { kind: "c", schemaVersion: "c/1", contentHash: "h", storageKey: "c/h", producerStageId: "c" };
      await mkdir(join(dir, "stage-runs"), { recursive: true });
      await writeFile(
        join(dir, "stage-runs", "c.json"),
        JSON.stringify({ runId: "r1", ...stageRun("c", ref) }),
        "utf-8"
      );

      const loaded = await store.load("r1");
      expect(loaded?.stageRuns.map((run) => run.stageId)).toEqual(["a", "c"]);
      expect(loaded?.outputs["c"]).toEqual(ref);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
