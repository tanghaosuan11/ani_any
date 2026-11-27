import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ContentModel } from "@aniany/contracts";
import { goldenCases } from "../../../tests/fixtures/golden";
import { sceneFillInteraction } from "../src/composition-fill";
import { sceneTextInteraction } from "../src/composition-text";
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
  id: "cap-text",
  targetProfile: "web",
  visual: ["visual.text"].map((id) => descriptor(id, "visual")),
  interaction: ["interaction.reveal", "interaction.text"].map((id) => descriptor(id, "interaction")),
  contentHash: "c",
};

const base: ContentModel = {
  ...goldenCases[0]!.contentModel,
  kind: "narrative",
  material: [],
  answer: { answer: "因为力改变运动状态" },
};

describe("开放作答意图", () => {
  it("practice.text=auto 时挂在最后一步", () => {
    const plan = direct({ contentModel: base, capability, frame: base.frame, policy: { id: "p", version: "1", practice: { text: "auto" } } });
    const intents = plan.scenes.flatMap((scene) => scene.beats.flatMap((beat) => beat.interactionIntents));
    expect(intents.find((intent) => intent.requiredCapabilities.includes("interaction.text"))).toMatchObject({
      purpose: "check-understanding",
      learnerAction: "input",
    });
  });

  it("缺省不生成", () => {
    const plan = direct({ contentModel: base, capability, frame: base.frame });
    const intents = plan.scenes.flatMap((scene) => scene.beats.flatMap((beat) => beat.interactionIntents));
    expect(intents.some((intent) => intent.requiredCapabilities.includes("interaction.text"))).toBe(false);
  });

  it("计算题不生成", () => {
    const computed = { ...base, kind: "computed" as const };
    const plan = direct({ contentModel: computed, capability, frame: base.frame, policy: { id: "p", version: "1", practice: { text: "auto" } } });
    const intents = plan.scenes.flatMap((scene) => scene.beats.flatMap((beat) => beat.interactionIntents));
    expect(intents.some((intent) => intent.requiredCapabilities.includes("interaction.text"))).toBe(false);
  });
});

describe("开放作答绑定", () => {
  const intent = {
    id: "ii-b1-text",
    beatRef: "beat-1",
    purpose: "check-understanding" as const,
    learnerAction: "input" as const,
    targetRefs: [],
    requiredCapabilities: ["interaction.text"],
  };
  const plan = {
    id: "dp",
    scenes: [
      {
        id: "scene-1",
        role: "develop" as const,
        beats: [
          {
            id: "beat-1",
            contentStepRef: "s1",
            semanticRefs: [],
            visual: { requiredCapabilities: ["visual.text"], preferredCapabilities: [], emphasisRefs: [] },
            interactionIntents: [intent],
            narration: { text: "讲完了", sentences: ["讲完了"], claimRefs: [], semanticRefs: [] },
          },
        ],
      },
    ],
  };

  it("生成多行 text 交互", () => {
    const notes: string[] = [];
    const text = sceneTextInteraction(plan.scenes[0]!, base, notes, "zh");
    expect(text).toMatchObject({ id: "ii-b1-text", kind: "text", multiline: true, minLength: 5, pauseBeat: "beat-1" });
    expect(notes[0]).toContain("text");
  });

  it("按讲解意图选提示语", () => {
    const summary = { ...base, frame: { ...base.frame, intent: "summarize" as const } };
    const text = sceneTextInteraction(plan.scenes[0]!, summary, [], "zh");
    expect(text?.label).toBe("用自己的话概括");
  });

  it("填空题不消费 text 意图", () => {
    expect(sceneFillInteraction(plan.scenes[0]!, base, [])).toBeUndefined();
  });
});
