import { describe, expect, it } from "vitest";
import type { ScenarioMaterial } from "@aniany/contracts";
import { compileDocument } from "@aniany/engine";
import { defineStagingStage, planLessonScript, resolveVisualEnvironment } from "@aniany/authoring";
import { generalCapabilities, generalCatalog, generalComponents, generalCompileSettings } from "@aniany/domains/profiles";
import { goldenCases } from "./fixtures/golden";

const scenarioMaterial: ScenarioMaterial = {
  schemaVersion: "scenario-bundle/2",
  id: "sm-test",
  panels: [],
  canvases: [
    {
      id: "cv-test",
      visual: {
        groups: [{ id: "c1", title: "当事人", entityRefs: ["jia", "yi"] }],
        entities: [
          { id: "jia", kind: "person", label: "甲", status: "positive" },
          { id: "yi", kind: "person", label: "乙", status: "warning" },
        ],
        relations: [{ id: "r1", from: "jia", to: "yi", label: "请求", blocked: true }],
      },
      steps: [
        { stepRef: "s1", addedRefs: ["jia"] },
        { stepRef: "s2", addedRefs: ["yi", "r1"] },
      ],
    },
  ],
};

describe("情景物料：Lesson Script → Staging → Compile", () => {
  it("编译情景浮层", async () => {
    const contentModel = goldenCases[0]!.contentModel;
    const lessonScript = planLessonScript({ contentModel });
    const environment = resolveVisualEnvironment({
      catalog: generalCatalog,
      components: generalComponents,
      capability: generalCapabilities,
    });
    const stage = defineStagingStage({ environment, components: generalComponents, language: "zh" });
    const outcome = await stage.execute(undefined as never, { lessonScript, contentModel, scenarioMaterial });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;

    const scene = outcome.output.document.scenes[0]!;
    expect(scene.nodes.some((node) => node.componentType === "scenario")).toBe(true);
    const compiled = compileDocument(outcome.output.document, generalCompileSettings());
    expect(compiled.issues.filter((issue) => issue.severity === "error")).toEqual([]);
    expect(compiled.ok).toBe(true);
  });
});
