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

const withFill: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap-fill",
  targetProfile: "web",
  visual: ["visual.text"].map((id) => descriptor(id, "visual")),
  interaction: ["interaction.fill"].map((id) => descriptor(id, "interaction")),
  contentHash: "c",
};

const contentModel = {
  ...goldenCases[0]!.contentModel,
  kind: "computed",
  answer: { answer: "x = 2" },
  target: { id: "x" },
  steps: [
    { id: "s1", kind: "given" as const, description: "解方程" },
    { id: "s2", kind: "conclusion" as const, description: "答案是 2", subject: "2" },
  ],
} as unknown as ContentModel;

describe("direct 输出的填空意图", () => {
  it("结论前一步产出 input 意图", () => {
    const plan = direct({ contentModel, capability: withFill, frame: contentModel.frame });
    const beats = plan.scenes.flatMap((scene) => scene.beats);
    const intent = beats.flatMap((beat) => beat.interactionIntents).find((candidate) => candidate.learnerAction === "input");
    expect(intent).toMatchObject({
      purpose: "check-understanding",
      learnerAction: "input",
      requiredCapabilities: ["interaction.fill"],
    });
    const conclusion = beats.find((beat) => beat.contentStepRef === "s2");
    expect(conclusion?.interactionIntents.some((candidate) => candidate.learnerAction === "input")).toBe(false);
  });

  it("没有 conclusion 步骤时问在最后一步之前", () => {
    const derivation = {
      ...contentModel,
      steps: [
        { id: "s1", kind: "derivation" as const, description: "移项" },
        { id: "s2", kind: "derivation" as const, description: "得到 x = 2", formula: "x = 2" },
      ],
    } as unknown as ContentModel;
    const plan = direct({ contentModel: derivation, capability: withFill, frame: derivation.frame });
    const beats = plan.scenes.flatMap((scene) => scene.beats);
    const intents = beats.flatMap((beat) => beat.interactionIntents);
    expect(intents.some((intent) => intent.learnerAction === "input")).toBe(true);
    const last = beats.at(-1);
    expect(last?.interactionIntents.some((intent) => intent.learnerAction === "input")).toBe(false);
  });

  it("选择题不再叠填空", () => {
    const choiceModel = {
      ...contentModel,
      material: [
        { id: "stem", kind: "stem", text: "题干" },
        { id: "a", kind: "option", label: "A", text: "甲" },
        { id: "b", kind: "option", label: "B", text: "乙" },
      ],
    } as unknown as ContentModel;
    const plan = direct({ contentModel: choiceModel, capability: withFill, frame: choiceModel.frame });
    expect(plan.scenes.flatMap((scene) => scene.beats).flatMap((beat) => beat.interactionIntents).some((intent) => intent.learnerAction === "input")).toBe(false);
  });

  it("policy 可关掉填空", () => {
    const plan = direct({
      contentModel,
      capability: withFill,
      frame: contentModel.frame,
      policy: { id: "p", version: "1", practice: { fill: "off" } },
    });
    expect(plan.scenes.flatMap((scene) => scene.beats).flatMap((beat) => beat.interactionIntents).some((intent) => intent.learnerAction === "input")).toBe(false);
  });

  it("能力未声明时不输出", () => {
    const without = { ...withFill, interaction: [], contentHash: "c2" };
    const plan = direct({ contentModel, capability: without, frame: contentModel.frame });
    expect(plan.scenes.flatMap((scene) => scene.beats).flatMap((beat) => beat.interactionIntents).some((intent) => intent.learnerAction === "input")).toBe(false);
  });
});
