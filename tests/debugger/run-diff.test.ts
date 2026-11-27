import { describe, expect, it } from "vitest";
import { diffStageSnapshots, stageSnapshots } from "@aniany/debug-core";

const before = stageSnapshots([
  { stageId: "knowledge", status: "succeeded", outputRef: { contentHash: "aaa" } },
  { stageId: "direction", status: "succeeded", outputRef: { contentHash: "d1" } },
  { stageId: "compile", status: "succeeded", outputRef: { contentHash: "c1" } },
  { stageId: "coverage", status: "succeeded" },
]);

describe("运行阶段快照对比", () => {
  it("hash 变化按阶段列出", () => {
    const after = stageSnapshots([
      { stageId: "knowledge", status: "succeeded", outputRef: { contentHash: "bbb" } },
      { stageId: "direction", status: "succeeded", outputRef: { contentHash: "d2" } },
      { stageId: "compile", status: "succeeded", outputRef: { contentHash: "c1" } },
      { stageId: "coverage", status: "succeeded" },
    ]);
    expect(diffStageSnapshots(before, after)).toEqual({
      changed: ["knowledge", "direction"],
      added: [],
      removed: [],
      statusChanged: [],
    });
  });

  it("新增与移除分开列", () => {
    const after = stageSnapshots([
      { stageId: "knowledge", status: "succeeded", outputRef: { contentHash: "aaa" } },
      { stageId: "direction", status: "succeeded", outputRef: { contentHash: "d1" } },
      { stageId: "compile", status: "succeeded", outputRef: { contentHash: "c1" } },
      { stageId: "flow-plan", status: "succeeded", outputRef: { contentHash: "f1" } },
    ]);
    const diff = diffStageSnapshots(before, after);
    expect(diff.added).toEqual(["flow-plan"]);
    expect(diff.removed).toEqual(["coverage"]);
    expect(diff.changed).toEqual([]);
  });

  it("状态变化单独记录", () => {
    const after = stageSnapshots([
      { stageId: "knowledge", status: "succeeded", outputRef: { contentHash: "aaa" } },
      { stageId: "direction", status: "succeeded", outputRef: { contentHash: "d1" } },
      { stageId: "compile", status: "succeeded", outputRef: { contentHash: "c1" } },
      { stageId: "coverage", status: "failed" },
    ]);
    expect(diffStageSnapshots(before, after).statusChanged).toEqual([
      { stageId: "coverage", from: "succeeded", to: "failed" },
    ]);
  });

  it("阶段失败导致 hash 消失算变化", () => {
    const after = stageSnapshots([
      { stageId: "knowledge", status: "succeeded", outputRef: { contentHash: "aaa" } },
      { stageId: "direction", status: "failed" },
      { stageId: "compile", status: "succeeded", outputRef: { contentHash: "c1" } },
      { stageId: "coverage", status: "succeeded" },
    ]);
    expect(diffStageSnapshots(before, after).changed).toEqual(["direction"]);
  });

  it("完全一致时没有变化", () => {
    expect(diffStageSnapshots(before, before)).toEqual({ changed: [], added: [], removed: [], statusChanged: [] });
  });
});
