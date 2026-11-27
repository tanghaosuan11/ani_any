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

const withMatch: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap-match",
  targetProfile: "web",
  visual: ["visual.text"].map((id) => descriptor(id, "visual")),
  interaction: ["interaction.match", "interaction.drag"].map((id) => descriptor(id, "interaction")),
  contentHash: "c",
};

const entities = [
  { id: "a", kind: "concept", label: "甲", description: "甲的定义" },
  { id: "b", kind: "concept", label: "乙", description: "乙的定义" },
  { id: "c", kind: "concept", label: "丙", description: "丙的定义" },
];

const contentModel = {
  ...goldenCases[0]!.contentModel,
  kind: "narrative",
  entities,
  material: [{ id: "stem", kind: "stem", text: "题干" }],
  steps: [
    { id: "s1", kind: "reason" as const, description: "讲解" },
    { id: "s2", kind: "conclusion" as const, description: "结论", subject: "答案" },
  ],
  answer: undefined,
} as unknown as ContentModel;

function inputs(cm: ContentModel, capability: CapabilitySnapshot) {
  return direct({ contentModel: cm, capability, frame: cm.frame })
    .scenes.flatMap((scene) => scene.beats)
    .flatMap((beat) => beat.interactionIntents);
}

describe("direct 输出的配对意图", () => {
  it("narrative + 概念定义足够时产出 guided-practice", () => {
    const intent = inputs(contentModel, withMatch).find((item) => item.purpose === "guided-practice");
    expect(intent).toMatchObject({ learnerAction: "choose", requiredCapabilities: ["interaction.match"] });
  });

  it("computed 不产出配对", () => {
    const computed = { ...contentModel, kind: "computed" } as unknown as ContentModel;
    expect(inputs(computed, withMatch).some((item) => item.purpose === "guided-practice")).toBe(false);
  });

  it("选择题材料不产出配对", () => {
    const choice = {
      ...contentModel,
      material: [
        { id: "stem", kind: "stem", text: "题干" },
        { id: "a", kind: "option", label: "A", text: "甲" },
        { id: "b", kind: "option", label: "B", text: "乙" },
      ],
    } as unknown as ContentModel;
    expect(inputs(choice, withMatch).some((item) => item.purpose === "guided-practice")).toBe(false);
  });

  it("policy 可关掉配对", () => {
    const plan = direct({
      contentModel,
      capability: withMatch,
      frame: contentModel.frame,
      policy: { id: "p", version: "1", practice: { assignment: "off" } },
    });
    expect(plan.scenes.flatMap((scene) => scene.beats).flatMap((beat) => beat.interactionIntents).some((intent) => intent.purpose === "guided-practice")).toBe(false);
  });

  it("policy 可切换成拖拽", () => {
    const plan = direct({
      contentModel,
      capability: withMatch,
      frame: contentModel.frame,
      policy: { id: "p", version: "1", practice: { assignment: "drag" } },
    });
    const intent = plan.scenes.flatMap((scene) => scene.beats).flatMap((beat) => beat.interactionIntents).find((item) => item.purpose === "guided-practice");
    expect(intent).toMatchObject({ learnerAction: "drag", requiredCapabilities: ["interaction.drag"] });
  });

  it("能力未声明时不产出", () => {
    const without = { ...withMatch, interaction: [], contentHash: "c2" };
    expect(inputs(contentModel, without).some((item) => item.purpose === "guided-practice")).toBe(false);
  });
});
