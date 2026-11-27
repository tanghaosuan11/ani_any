import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ArtifactEnvelope } from "@aniany/contracts";
import { FileArtifactStore, FileRunStore, type PipelineRunManifest } from "../src/index";

let dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "aniany-store-"));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

const envelope: ArtifactEnvelope<unknown> = {
  kind: "example",
  schemaVersion: "example/1",
  producer: { stageId: "source", contractVersion: "1", implementationVersion: "1", runId: "r", stageRunId: "sr" },
  inputRefs: [],
  payload: { n: 1 },
  diagnostics: [],
};

describe("FileArtifactStore", () => {
  it("put 后 read 还原", async () => {
    const store = new FileArtifactStore(tmp());
    const ref = await store.put(envelope);
    const back = await store.read(ref);
    expect(back.payload).toEqual({ n: 1 });
    expect(ref.kind).toBe("example");
  });
});

describe("FileRunStore", () => {
  it("save 后 load 还原", async () => {
    const store = new FileRunStore(tmp());
    const manifest: PipelineRunManifest = {
      runId: "run-1",
      workflowId: "w",
      workflowVersion: "1",
      status: "completed",
      seedHash: "h",
      stageRuns: [],
      createdAt: "t",
      updatedAt: "t",
      outputs: {},
    };
    await store.save(manifest);
    const back = await store.load("run-1");
    expect(back?.workflowId).toBe("w");
  });

  it("load 不存在的 run 返回空", async () => {
    const store = new FileRunStore(tmp());
    expect(await store.load("nope")).toBeUndefined();
  });
});
