import { describe, expect, it } from "vitest";
import type { ContentModel } from "@aniany/contracts";
import { sliderIntent } from "../src/direction-expression";

const frames = [0.5, 1, 1.5].map((value) => ({
  value,
  curves: [{ kind: "polynomial", coefficients: [0, 0, value] }],
}));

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
      curves: frames[1]!.curves,
      parameter: { name: "a", min: 0.5, max: 1.5, step: 0.5, value: 1 },
      frames,
    },
  ],
} as unknown as ContentModel;

const gateWith = { has: (id: string) => id === "interaction.slider", diagnostics: () => [] };
const gateWithout = { has: () => false, diagnostics: () => [] };

describe("滑块意图", () => {
  it("参数化坐标事实产出 explore/drag 意图", () => {
    expect(sliderIntent("beat-1", "s1", contentModel, gateWith)).toEqual({
      id: "ii-beat-1-slider",
      beatRef: "beat-1",
      purpose: "explore",
      learnerAction: "drag",
      targetRefs: ["plot-1"],
      requiredCapabilities: ["interaction.slider"],
    });
  });

  it("能力未开启时不产出", () => {
    expect(sliderIntent("beat-1", "s1", contentModel, gateWithout)).toBeUndefined();
  });

  it("缺 frames 时不产出", () => {
    const noFrames = { plots: [{ ...(contentModel.plots![0] as object), frames: undefined }] } as unknown as ContentModel;
    expect(sliderIntent("beat-1", "s1", noFrames, gateWith)).toBeUndefined();
  });
});
