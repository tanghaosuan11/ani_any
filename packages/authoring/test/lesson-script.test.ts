import { describe, expect, it } from "vitest";
import type { ContentModel } from "@aniany/contracts";
import { lessonScriptPolicyFromDirection } from "@aniany/contracts";
import { goldenCases } from "../../../tests/fixtures/golden";
import { defineLessonScriptStage, planLessonScript } from "../src/lesson-script";

const contentModel = goldenCases[0]!.contentModel;

describe("Lesson Script 规划", () => {
  it("输出 Beat，不输出 Scene 与视觉字段", () => {
    const script = planLessonScript({ contentModel });
    expect(script.schemaVersion).toBe("lesson-script/1");
    expect(script.contentModelRef).toBe(contentModel.id);
    expect(script).not.toHaveProperty("scenes");
    expect(script.beats.length).toBeGreaterThan(0);
    for (const beat of script.beats) {
      expect(beat).not.toHaveProperty("formula");
      expect(beat).not.toHaveProperty("transform");
      expect(beat).not.toHaveProperty("visual");
      expect(beat.narration.text.length).toBeGreaterThan(0);
      expect(beat.teaching.emphasisRefs).toBeDefined();
    }
  });

  it("教学策略剥离视觉字段与交互能力", () => {
    const policy = lessonScriptPolicyFromDirection({
      id: "dp-test",
      version: "1",
      visualCapabilities: ["visual.steps"],
      interactionRules: [
        {
          role: "verify",
          purpose: "check-understanding",
          learnerAction: "choose",
          requiredCapabilities: ["interaction.choice"],
        },
      ],
    });
    expect(policy).not.toHaveProperty("visualCapabilities");
    expect(policy.interactionRules?.[0]).not.toHaveProperty("requiredCapabilities");
  });

  it("每个 Beat 指向存在的 Step，且覆盖讲解步骤", () => {
    const script = planLessonScript({ contentModel });
    const stepIds = new Set((contentModel.steps ?? []).map((step) => step.id));
    const covered = new Set(script.beats.map((beat) => beat.stepRef));
    for (const beat of script.beats) expect(stepIds.has(beat.stepRef)).toBe(true);
    for (const step of contentModel.steps ?? []) expect(covered.has(step.id)).toBe(true);
  });

  it("交互意图不带能力门控", () => {
    const script = planLessonScript({ contentModel });
    for (const beat of script.beats) {
      for (const intent of beat.interactionIntents) {
        expect(intent).not.toHaveProperty("requiredCapabilities");
        expect(intent).not.toHaveProperty("beatRef");
      }
    }
  });

  it("阶段包装输出同一份脚本", async () => {
    const stage = defineLessonScriptStage();
    const outcome = await stage.execute(undefined as never, { contentModel });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;
    expect(outcome.output.beats.map((beat) => beat.id)).toEqual(planLessonScript({ contentModel }).beats.map((beat) => beat.id));
    expect(stage.artifactKind).toBe("lesson-script");
    expect(stage.artifactSchemaVersion).toBe("lesson-script/1");
  });

  it("交互按教学段落分组，不跨段落共用全局索引", () => {
    const model: ContentModel = {
      ...contentModel,
      kind: "computed",
      sections: [
        { id: "sec-1", title: "第一问" },
        { id: "sec-2", title: "第二问" },
      ],
      answer: { answer: "x = 1" },
      steps: [
        { id: "a1", kind: "reason", description: "第一问理由", formula: "x = 1", section: "sec-1" },
        { id: "a2", kind: "conclusion", description: "第一问答案", section: "sec-1" },
        { id: "b1", kind: "reason", description: "第二问理由", formula: "x = 2", section: "sec-2" },
        { id: "b2", kind: "conclusion", description: "第二问答案", section: "sec-2" },
      ],
    };
    const script = planLessonScript({ contentModel: model, policy: { id: "p", version: "1", practice: { fill: "auto" } } });
    const fillSteps = script.beats
      .filter((beat) => beat.interactionIntents.some((intent) => intent.id.includes("-fill")))
      .map((beat) => beat.stepRef);
    expect(fillSteps).toEqual(["a1", "b1"]);
  });

  it("默认不生成作答表单", () => {
    const script = planLessonScript({ contentModel });
    const ids = script.beats.flatMap((beat) => beat.interactionIntents.map((intent) => intent.id));
    expect(ids.some((id) => /-(choice|fill|text|match)$/.test(id))).toBe(false);
  });

  it("显式 practice 才生成填空", () => {
    const model = { ...contentModel, kind: "computed" as const, answer: { answer: "x = 2" } };
    const script = planLessonScript({ contentModel: model, policy: { id: "p", version: "1", practice: { fill: "auto" } } });
    expect(script.beats.some((beat) => beat.interactionIntents.some((intent) => intent.id.endsWith("-fill")))).toBe(true);
  });

  it("知识点步骤标记 reference 并保留概念强调", () => {
    const knowledgeModel: ContentModel = {
      ...contentModel,
      kind: "narrative",
      frame: { ...contentModel.frame, intent: "explain", contentKind: "narrative" },
      entities: [
        { id: "e1", label: "蒸发", description: "液态水变成水蒸气" },
        { id: "e2", label: "凝结" },
      ],
      relations: [{ id: "r1", kind: "sequence", fromRef: "e1", toRef: "e2" }],
      steps: [{ id: "k1", kind: "knowledge", relationRefs: ["r1"] }],
      material: undefined,
    };
    const script = planLessonScript({ contentModel: knowledgeModel, policy: { id: "p", version: "1", introduceKnowledge: true } });
    expect(script.beats.length).toBeGreaterThan(1);
    expect(script.beats.every((beat) => beat.teaching.reference === true)).toBe(true);
    expect(script.beats.some((beat) => beat.teaching.emphasisRefs.includes("e1"))).toBe(true);
  });
});
