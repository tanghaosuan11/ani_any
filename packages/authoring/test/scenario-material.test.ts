import { describe, expect, it } from "vitest";
import type { LessonScript, ScenarioBundle } from "@aniany/contracts";
import { ScenarioMaterialSchema } from "@aniany/contracts";
import { goldenCases } from "../../../tests/fixtures/golden";
import { attachScenarioBeatRefs, defineScenarioMaterialStage, scenarioMaterialFromBundle } from "../src/scenario-material";

const bundle: ScenarioBundle = {
  schemaVersion: "scenario-bundle/1",
  id: "sb-1",
  panels: [
    {
      stepRef: "s1",
      visual: {
        columns: [{ id: "c1", title: "债权人", entities: ["jia"] }],
        entities: [
          { id: "jia", kind: "person", label: "甲", tone: "success" },
          { id: "yi", kind: "person", label: "乙", tone: "warn" },
        ],
        tags: [{ id: "t1", entity: "yi", text: "未收到通知", tone: "warn" }],
        relations: [{ id: "r1", from: "jia", to: "yi", label: "通知", tone: "error", blocked: true }],
        marks: [{ id: "m1", entity: "yi", kind: "cross" }],
      },
      reveal: [["jia"], ["yi", "t1"], ["r1", "m1"]],
    },
  ],
  canvases: [
    {
      id: "cv-1",
      visual: {
        columns: [{ id: "c1", entities: ["jia", "yi"] }],
        entities: [
          { id: "jia", kind: "person", label: "甲" },
          { id: "yi", kind: "person", label: "乙" },
        ],
      },
      steps: [
        { stepRef: "s1", reveal: [["jia"]] },
        { stepRef: "s2", reveal: [["yi"]] },
      ],
    },
  ],
};

const lessonScript: LessonScript = {
  schemaVersion: "lesson-script/1",
  id: "ls-1",
  contentModelRef: "cm-1",
  beats: [
    {
      id: "b1",
      stepRef: "s1",
      narration: { text: "第一步", sentences: ["第一步"], claimRefs: [], semanticRefs: [] },
      teaching: { emphasisRefs: [] },
      interactionIntents: [],
    },
    {
      id: "b2",
      stepRef: "s2",
      narration: { text: "第二步", sentences: ["第二步"], claimRefs: [], semanticRefs: [] },
      teaching: { emphasisRefs: [] },
      interactionIntents: [],
    },
    {
      id: "b3",
      stepRef: "s2",
      narration: { text: "再一步", sentences: ["再一步"], claimRefs: [], semanticRefs: [] },
      teaching: { emphasisRefs: [] },
      interactionIntents: [],
    },
  ],
  diagnostics: [],
};

describe("ScenarioMaterial 转换", () => {
  it("列变分组、tone 变 status、reveal 变 addedRefs", () => {
    const material = scenarioMaterialFromBundle(bundle);
    expect(ScenarioMaterialSchema.safeParse(material).success).toBe(true);
    const panel = material.panels[0]!;
    expect(panel.visual.groups[0]).toMatchObject({ id: "c1", title: "债权人", entityRefs: ["jia"] });
    expect(panel.visual.entities.find((entity) => entity.id === "jia")?.status).toBe("positive");
    expect(panel.visual.entities.find((entity) => entity.id === "yi")?.status).toBe("warning");
    expect(panel.visual.tags?.[0]?.status).toBe("warning");
    expect(panel.visual.relations?.[0]).toMatchObject({ status: "negative", blocked: true });
    expect(panel.addedRefs).toEqual(["jia", "yi", "t1", "r1", "m1"]);
    expect(panel.visual).not.toHaveProperty("columns");
    expect(panel).not.toHaveProperty("reveal");
  });

  it("canvas 也转成 addedRefs", () => {
    const material = scenarioMaterialFromBundle(bundle);
    expect(material.canvases?.[0]?.steps).toEqual([
      { stepRef: "s1", addedRefs: ["jia"] },
      { stepRef: "s2", addedRefs: ["yi"] },
    ]);
  });

  it("只在 Step 恰好一个 Beat 时补 beatRef", () => {
    const material = attachScenarioBeatRefs(scenarioMaterialFromBundle(bundle), lessonScript);
    expect(material.panels[0]?.beatRef).toBe("b1");
    expect(material.canvases?.[0]?.steps[0]?.beatRef).toBe("b1");
    expect(material.canvases?.[0]?.steps[1]?.beatRef).toBeUndefined();
  });

  it("适配 Stage 输出合法 ScenarioMaterial", async () => {
    const stage = defineScenarioMaterialStage();
    const outcome = await stage.execute(undefined as never, {
      scenario: bundle,
      lessonScript,
      contentModel: goldenCases[0]!.contentModel,
    });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;
    expect(ScenarioMaterialSchema.safeParse(outcome.output).success).toBe(true);
    expect(stage.artifactKind).toBe("scenario-material");
    expect(stage.artifactSchemaVersion).toBe("scenario-bundle/2");
  });
});
