import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runEditEntries } from "@aniany/debug-core";
import { runEditHistory } from "../../scripts/lib/debug/edit-payload";

const bases: string[] = [];

afterAll(() => {
  for (const base of bases) rmSync(base, { recursive: true, force: true });
});

describe("编辑审计条目", () => {
  it("按前后快照算出受影响阶段", () => {
    const entries = runEditEntries([
      {
        stageId: "knowledge",
        at: "2026-01-01T00:00:00.000Z",
        before: "a",
        after: "b",
        stagesBefore: [
          { stageId: "knowledge", status: "succeeded", contentHash: "a" },
          { stageId: "direction", status: "succeeded", contentHash: "d1" },
        ],
        stagesAfter: [
          { stageId: "knowledge", status: "succeeded", contentHash: "b" },
          { stageId: "direction", status: "succeeded", contentHash: "d2" },
        ],
      },
    ]);
    expect(entries[0]?.changedStages).toEqual(["knowledge", "direction"]);
  });

  it("缺快照时不给受影响阶段", () => {
    expect(runEditEntries([{ stageId: "knowledge", at: "t", before: "a", after: "b" }])[0]).toEqual({
      stageId: "knowledge",
      at: "t",
      before: "a",
      after: "b",
      changedStages: [],
    });
  });

  it("从落盘记录读出影响阶段", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-edits-"));
    bases.push(base);
    mkdirSync(join(base, "run-test"), { recursive: true });
    writeFileSync(
      join(base, "run-test", "edit-history.json"),
      JSON.stringify([
        {
          stageId: "knowledge",
          at: "2026-01-01T00:00:00.000Z",
          beforeRef: { contentHash: "a" },
          afterRef: { contentHash: "b" },
          stagesBefore: [{ stageId: "knowledge", status: "succeeded", contentHash: "a" }],
          stagesAfter: [{ stageId: "knowledge", status: "succeeded", contentHash: "b" }],
        },
        {
          stageId: "direction",
          at: "2026-01-02T00:00:00.000Z",
          beforeRef: { contentHash: "c" },
          afterRef: { contentHash: "d" },
        },
      ]),
      "utf-8"
    );
    expect(runEditHistory("run-test", base)).toEqual([
      { stageId: "knowledge", at: "2026-01-01T00:00:00.000Z", before: "a", after: "b", changedStages: ["knowledge"] },
      { stageId: "direction", at: "2026-01-02T00:00:00.000Z", before: "c", after: "d", changedStages: [] },
    ]);
  });
});
