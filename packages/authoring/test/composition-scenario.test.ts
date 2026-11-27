import { describe, expect, it } from "vitest";
import type { DirectionPlan, ScenarioCanvas } from "@aniany/contracts";
import { scenarioOverlays } from "../src/composition-scenario";

const scene = {
  id: "scene-1",
  beats: [
    { id: "b1", contentStepRef: "s1" },
    { id: "b2", contentStepRef: "s2" },
  ],
} as unknown as DirectionPlan["scenes"][number];

const canvas: ScenarioCanvas = {
  id: "canvas-1",
  visual: {
    columns: [{ id: "c1", title: "阶段", entities: ["a", "b"] }],
    entities: [
      { id: "a", kind: "document", label: "甲" },
      { id: "b", kind: "document", label: "乙" },
    ],
    relations: [{ id: "r", from: "a", to: "b" }],
  },
  steps: [
    { stepRef: "s1", reveal: [["a"]] },
    { stepRef: "s2", reveal: [["b", "r"]] },
  ],
};

describe("情景画布", () => {
  it("跨拍复用同一视觉并累计元素", () => {
    const overlays = scenarioOverlays(scene, new Map(), "scenario", {}, [canvas]);
    expect(overlays.map((overlay) => overlay.node.id)).toEqual(["scenario-b1", "scenario-b2"]);
    expect(overlays.map((overlay) => (overlay.node.props as { progress?: string }).progress)).toEqual(["1 / 2", "2 / 2"]);
    const first = overlays[0]!.partChanges.filter((change) => change.action === "show").map((change) => change.part);
    const second = overlays[1]!.partChanges.filter((change) => change.action === "show").map((change) => change.part);
    expect(first).toEqual(["scenario-b1#c-c1", "scenario-b1#e-a"]);
    expect(second).toEqual(["scenario-b2#c-c1", "scenario-b2#e-a", "scenario-b2#e-b", "scenario-b2#r-r"]);
  });
});
