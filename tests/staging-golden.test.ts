import { describe, expect, it } from "vitest";
import { compileDocument } from "@aniany/engine";
import { bindStagingPlan, planLessonScript, planStaging, resolveVisualEnvironment } from "@aniany/authoring";
import { generalCapabilities, generalCatalog, generalComponents, generalCompileSettings } from "@aniany/domains/profiles";
import { goldenCases } from "./fixtures/golden";

describe("Scene Staging：golden 全量", () => {
  for (const testCase of goldenCases) {
    it(`${testCase.id} 编译通过`, () => {
      const contentModel = testCase.contentModel;
      const environment = resolveVisualEnvironment({
        catalog: generalCatalog,
        components: generalComponents,
        capability: generalCapabilities,
      });
      const lessonScript = planLessonScript({
        contentModel,
        policy: { id: "dp-golden", version: "1", introduceKnowledge: true },
      });
      const plan = planStaging({ lessonScript, contentModel, environment });
      const binding = bindStagingPlan({
        plan,
        lessonScript,
        contentModel,
        components: generalComponents,
        environment,
      });
      expect(binding.output.document.scenes.length).toBeGreaterThan(0);
      const compiled = compileDocument(binding.output.document, generalCompileSettings());
      expect(compiled.issues.filter((issue) => issue.severity === "error")).toEqual([]);
      expect(compiled.ok).toBe(true);
    });
  }
});
