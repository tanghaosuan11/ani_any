import { describe, expect, it } from "vitest";
import type { BeatPlan, ComponentSnapshot, ContentModel, DirectionPlan } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { defineCompositionStage } from "../src/composition";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-fill",
  targetProfile: "web",
  components: [textRecipe("text", { implements: ["visual.text"] })],
  contentHash: "cs-fill",
};

const contentModel = {
  answer: { answer: "x = 2" },
  entities: [],
  claims: [],
  relations: [],
  assumptions: [],
  uncertainties: [],
  steps: [{ id: "s1", kind: "given", description: "解方程" }],
  frame: { intent: "solve", contentKind: "computed", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
} as unknown as ContentModel;

const beat: BeatPlan = {
  id: "b1",
  contentStepRef: "s1",
  semanticRefs: [],
  visual: { requiredCapabilities: ["visual.text"], preferredCapabilities: [], emphasisRefs: [] },
  interactionIntents: [
    {
      id: "ii-b1-fill",
      beatRef: "b1",
      purpose: "check-understanding",
      learnerAction: "input",
      targetRefs: ["x"],
      requiredCapabilities: ["interaction.fill"],
    },
  ],
  narration: { text: "答案是？", sentences: ["答案是？"], claimRefs: [], semanticRefs: [] },
};

const plan: DirectionPlan = {
  schemaVersion: "direction-plan/1",
  id: "dp",
  contentModelRef: "cm",
  scenes: [{ id: "s1", role: "develop", beats: [beat] }],
  diagnostics: [],
};

describe("composition 填空接线", () => {
  it("场景交互里出现 fill", async () => {
    const stage = defineCompositionStage({ components });
    const out = await stage.execute(undefined as never, { directionPlan: plan, contentModel, components, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    const scene = out.output.document.scenes[0]!;
    expect(scene.interactions).toEqual([
      {
        id: "ii-b1-fill",
        kind: "fill",
        input: "number",
        answers: ["x = 2", "x=2", "2"],
        label: "最终答案",
        pauseBeat: "b1",
      },
    ]);
  });
});
