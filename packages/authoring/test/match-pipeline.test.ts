import { describe, expect, it } from "vitest";
import type { BeatPlan, ComponentSnapshot, ContentModel, DirectionPlan } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { defineCompositionStage } from "../src/composition";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-match",
  targetProfile: "web",
  components: [textRecipe("text", { implements: ["visual.text"] })],
  contentHash: "cs-match",
};

const contentModel = {
  entities: [
    { id: "a", kind: "concept", label: "甲", description: "甲的定义" },
    { id: "b", kind: "concept", label: "乙", description: "乙的定义" },
    { id: "c", kind: "concept", label: "丙", description: "丙的定义" },
  ],
  claims: [],
  relations: [],
  assumptions: [],
  uncertainties: [],
  steps: [{ id: "s1", kind: "reason", description: "讲解" }],
  frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
} as unknown as ContentModel;

const beat: BeatPlan = {
  id: "b1",
  contentStepRef: "s1",
  semanticRefs: [],
  visual: { requiredCapabilities: ["visual.text"], preferredCapabilities: [], emphasisRefs: [] },
  interactionIntents: [
    {
      id: "ii-b1-match",
      beatRef: "b1",
      purpose: "guided-practice",
      learnerAction: "choose",
      targetRefs: ["a", "b", "c"],
      requiredCapabilities: ["interaction.match"],
    },
  ],
  narration: { text: "配对", sentences: ["配对"], claimRefs: [], semanticRefs: [] },
};

const plan: DirectionPlan = {
  schemaVersion: "direction-plan/1",
  id: "dp",
  contentModelRef: "cm",
  scenes: [{ id: "s1", role: "summarize", beats: [beat] }],
  diagnostics: [],
};

describe("composition 配对接线", () => {
  it("场景交互里出现 match", async () => {
    const out = await defineCompositionStage({ components }).execute(undefined as never, {
      directionPlan: plan,
      contentModel,
      components,
      patterns: [],
    });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    const scene = out.output.document.scenes[0]!;
    expect(scene.interactions).toHaveLength(1);
    expect(scene.interactions![0]).toMatchObject({
      id: "ii-b1-match",
      kind: "match",
      label: "配对概念与定义",
      pauseBeat: "b1",
    });
  });
});
