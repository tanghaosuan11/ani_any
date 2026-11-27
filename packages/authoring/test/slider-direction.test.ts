import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ContentModel } from "@aniany/contracts";
import { goldenCases } from "../../../tests/fixtures/golden";
import { direct } from "../src/direction-planner";

const descriptor = (id: string, kind: "visual" | "interaction") => ({
  id,
  kind,
  version: "1",
  summary: id,
  supports: [],
  refs: [],
  constraints: {},
  platforms: ["web"],
});

const capability: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap-slider",
  targetProfile: "web",
  visual: ["visual.text", "visual.plot"].map((id) => descriptor(id, "visual")),
  interaction: ["interaction.reveal", "interaction.slider"].map((id) => descriptor(id, "interaction")),
  contentHash: "c",
};

describe("direct 输出的滑块意图", () => {
  it("参数化坐标事实挂在对应步骤的 beat 上", () => {
    const base = goldenCases[0]!.contentModel;
    const stepId = base.steps![0]!.id;
    const contentModel = {
      ...base,
      plots: [
        {
          kind: "cartesian",
          id: "plot-1",
          stepRef: stepId,
          xMin: -3,
          xMax: 3,
          yMin: 0,
          yMax: 6,
          curves: [{ kind: "polynomial", coefficients: [0, 0, 1] }],
          parameter: { name: "a", min: 0.5, max: 1.5, step: 0.5, value: 1 },
          frames: [0.5, 1, 1.5].map((value) => ({ value, curves: [{ kind: "polynomial", coefficients: [0, 0, value] }] })),
        },
      ],
    } as unknown as ContentModel;

    const plan = direct({ contentModel, capability, frame: contentModel.frame });
    const intents = plan.scenes.flatMap((scene) => scene.beats.flatMap((beat) => beat.interactionIntents));
    const slider = intents.find((intent) => intent.purpose === "explore" && intent.learnerAction === "drag");
    expect(slider).toMatchObject({
      purpose: "explore",
      learnerAction: "drag",
      targetRefs: ["plot-1"],
      requiredCapabilities: ["interaction.slider"],
    });
  });

  it("能力未声明时不输出", () => {
    const base = goldenCases[0]!.contentModel;
    const stepId = base.steps![0]!.id;
    const contentModel = {
      ...base,
      plots: [
        {
          kind: "cartesian",
          id: "plot-1",
          stepRef: stepId,
          curves: [{ kind: "polynomial", coefficients: [0, 0, 1] }],
          parameter: { name: "a", min: 0.5, max: 1.5 },
          frames: [0.5, 1, 1.5].map((value) => ({ value, curves: [{ kind: "polynomial", coefficients: [0, 0, value] }] })),
        },
      ],
    } as unknown as ContentModel;
    const without = {
      ...capability,
      interaction: [descriptor("interaction.reveal", "interaction")],
      contentHash: "c2",
    };
    const plan = direct({ contentModel, capability: without, frame: contentModel.frame });
    const intents = plan.scenes.flatMap((scene) => scene.beats.flatMap((beat) => beat.interactionIntents));
    expect(intents.some((intent) => intent.purpose === "explore")).toBe(false);
  });
});
