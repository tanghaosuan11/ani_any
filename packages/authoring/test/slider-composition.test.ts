import { describe, expect, it } from "vitest";
import type { ContentModel, DirectionPlan } from "@aniany/contracts";
import { sceneSliderInteraction } from "../src/composition-slider";

const curves = (a: number) => [{ kind: "polynomial", coefficients: [0, 0, a] }];
const frames = [0.5, 1, 1.5].map((value) => ({ value, curves: curves(value) }));

const contentModel = {
  plots: [
    {
      kind: "cartesian",
      id: "plot-1",
      stepRef: "s1",
      xMin: -3,
      xMax: 3,
      yMin: 0,
      yMax: 6,
      label: "y = a x²",
      curves: curves(1),
      parameter: { name: "a", min: 0.5, max: 1.5, step: 0.5, value: 1 },
      frames,
    },
  ],
} as unknown as ContentModel;

const intent = {
  id: "ii-beat-1-slider",
  beatRef: "beat-1",
  purpose: "explore",
  learnerAction: "drag",
  targetRefs: ["plot-1"],
  requiredCapabilities: ["interaction.slider"],
};

function scene(): DirectionPlan["scenes"][number] {
  return {
    id: "scene-1",
    role: "develop",
    beats: [
      {
        id: "beat-1",
        contentStepRef: "s1",
        visual: { requiredCapabilities: ["visual.plot"], preferredCapabilities: [], emphasisRefs: [] },
        interactionIntents: [intent],
        narration: { text: "拖动参数", sentences: ["拖动参数"], claimRefs: [], semanticRefs: [] },
      },
    ],
  } as unknown as DirectionPlan["scenes"][number];
}

describe("滑块绑定", () => {
  it("参数事实写成场景 slider", () => {
    const notes: string[] = [];
    const slider = sceneSliderInteraction(scene(), contentModel, new Set(["n-beat-1"]), notes);
    expect(slider).toMatchObject({
      id: "ii-beat-1-slider",
      kind: "slider",
      parameter: "a",
      min: 0.5,
      max: 1.5,
      step: 0.5,
      value: 1,
      nodeId: "n-beat-1",
    });
    expect(slider?.frames).toHaveLength(3);
    expect(slider?.frames[1]).toEqual({
      value: 1,
      props: { kind: "cartesian", id: "plot-1", stepRef: "s1", xMin: -3, xMax: 3, yMin: 0, yMax: 6, label: "y = a x²", curves: curves(1) },
    });
    expect(notes).toEqual([]);
  });

  it("目标节点不存在时不生成", () => {
    const notes: string[] = [];
    expect(sceneSliderInteraction(scene(), contentModel, new Set(), notes)).toBeUndefined();
    expect(notes[0]).toContain("未生成");
  });

  it("没有滑块意图时不生成", () => {
    const scenePlan = scene();
    scenePlan.beats[0]!.interactionIntents = [];
    expect(sceneSliderInteraction(scenePlan, contentModel, new Set(["n-beat-1"]), [])).toBeUndefined();
  });
});
