import { describe, expect, it } from "vitest";
import { evaluateLessonCoverage, verifyLessonScript } from "@aniany/horizontal";
import { defineStagingStage, planLessonScript, resolveVisualEnvironment } from "@aniany/authoring";
import { generalCapabilities, generalCatalog, generalComponents } from "@aniany/domains/profiles";
import { goldenCases } from "./fixtures/golden";

describe("Lesson Script 横向报告", () => {
  it("coverage / verification 可消费新路径产物", async () => {
    const golden = goldenCases[0]!;
    const contentModel = golden.contentModel;
    const lessonScript = planLessonScript({ contentModel });
    const environment = resolveVisualEnvironment({
      catalog: generalCatalog,
      components: generalComponents,
      capability: generalCapabilities,
    });
    const stage = defineStagingStage({ environment, components: generalComponents, language: "zh" });
    const outcome = await stage.execute(undefined as never, { lessonScript, contentModel });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;

    const coverage = evaluateLessonCoverage(lessonScript, outcome.output, contentModel);
    expect(coverage.status).toBe("pass");

    const verification = verifyLessonScript(golden.knowledge, contentModel, lessonScript);
    expect(verification.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(false);
  });
});
