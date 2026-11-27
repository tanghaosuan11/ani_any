import { describe, expect, it } from "vitest";
import type { BeatPlan, ComponentSnapshot, ContentModel, DirectionPlan } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { goldenCases } from "../../../tests/fixtures/golden";
import { defineCompositionStage } from "../src/composition";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-slider",
  targetProfile: "web",
  components: [textRecipe("plot", { implements: ["visual.plot"] })],
  contentHash: "cs-slider",
};

const curves = (a: number) => [{ kind: "polynomial", coefficients: [0, 0, a] }];
const plotFact = {
  kind: "cartesian" as const,
  id: "plot-1",
  stepRef: "s1",
  xMin: -3,
  xMax: 3,
  yMin: 0,
  yMax: 6,
  label: "y = a x²",
  curves: curves(1),
  parameter: { name: "a", min: 0.5, max: 1.5, step: 0.5, value: 1 },
  frames: [0.5, 1, 1.5].map((value) => ({ value, curves: curves(value) })),
};

const contentModel = {
  ...goldenCases[0]!.contentModel,
  plots: [plotFact],
  steps: [{ id: "s1", kind: "derivation" as const, description: "拖动参数" }],
} as unknown as ContentModel;

const beat: BeatPlan = {
  id: "b1",
  contentStepRef: "s1",
  semanticRefs: [],
  visual: { requiredCapabilities: ["visual.plot"], preferredCapabilities: [], emphasisRefs: [] },
  interactionIntents: [
    {
      id: "ii-b1-slider",
      beatRef: "b1",
      purpose: "explore",
      learnerAction: "drag",
      targetRefs: ["plot-1"],
      requiredCapabilities: ["interaction.slider"],
    },
  ],
  narration: { text: "拖动参数", sentences: ["拖动参数"], claimRefs: [], semanticRefs: [] },
};

const plan: DirectionPlan = {
  schemaVersion: "direction-plan/1",
  id: "dp",
  contentModelRef: "cm",
  scenes: [{ id: "s1", role: "develop", beats: [beat] }],
  diagnostics: [],
};

describe("composition 滑块接线", () => {
  it("场景交互里出现 slider，帧来自坐标事实", async () => {
    const stage = defineCompositionStage({
      components,
      composeProps: (_beat, type) => (type === "plot" ? { ...plotFact } : undefined),
    });
    const out = await stage.execute(undefined as never, { directionPlan: plan, contentModel, components, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    const scene = out.output.document.scenes[0]!;
    expect(scene.interactions).toHaveLength(1);
    expect(scene.interactions![0]).toMatchObject({
      id: "ii-b1-slider",
      kind: "slider",
      parameter: "a",
      min: 0.5,
      max: 1.5,
      value: 1,
      nodeId: "n-b1",
    });
    expect((scene.interactions![0] as { frames: unknown[] }).frames).toHaveLength(3);
  });
});
