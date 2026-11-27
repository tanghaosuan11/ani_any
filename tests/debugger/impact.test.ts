import { describe, expect, it } from "vitest";
import type { StageNode } from "@aniany/pipeline";
import { classifyImpact } from "@aniany/debug-core";

function stage(id: string, kind: "model" | "pure", dependencies: string[] = []): StageNode {
  return {
    id,
    kind,
    dependencies: dependencies.map((stageId) => ({ stageId, artifactKind: "x", schemaVersion: "1" })),
  } as unknown as StageNode;
}

const chain = [
  stage("source", "model"),
  stage("knowledge", "model", ["source"]),
  stage("content-model", "pure", ["knowledge", "source"]),
  stage("direction", "pure", ["content-model"]),
  stage("composition", "pure", ["direction"]),
  stage("compile", "pure", ["composition"]),
];

describe("编辑影响范围", () => {
  it("knowledge 下游全是确定性重算", () => {
    const impact = classifyImpact(chain, "knowledge");
    expect(impact.recompute).toEqual(["content-model", "direction", "composition", "compile"]);
    expect(impact.reuse).toEqual([]);
  });

  it("source 下游的 knowledge 归入沿用", () => {
    const impact = classifyImpact(chain, "source");
    expect(impact.reuse).toEqual(["knowledge"]);
    expect(impact.recompute).toEqual(["content-model", "direction", "composition", "compile"]);
  });

  it("叶子阶段没有下游", () => {
    const impact = classifyImpact(chain, "compile");
    expect(impact).toEqual({ recompute: [], reuse: [] });
  });
});
