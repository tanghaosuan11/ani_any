import { describe, expect, it } from "vitest";
import { compileDocument } from "@aniany/engine";
import { defineStagingStage, planLessonScript, resolveVisualEnvironment } from "@aniany/authoring";
import { generalCapabilities, generalCatalog, generalComponents, generalCompileSettings } from "@aniany/domains/profiles";
import { goldenCases } from "./fixtures/golden";

describe("数学推导：Lesson Script → Staging → Compile", () => {
  it("编译可播放文档", async () => {
    const contentModel = goldenCases[0]!.contentModel;
    const lessonScript = planLessonScript({ contentModel });
    const environment = resolveVisualEnvironment({
      catalog: generalCatalog,
      components: generalComponents,
      capability: generalCapabilities,
    });
    const stage = defineStagingStage({
      environment,
      components: generalComponents,
      language: "zh",
    });
    const outcome = await stage.execute(undefined as never, { lessonScript, contentModel });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;

    expect(outcome.output.document.scenes).toHaveLength(1);
    expect(outcome.output.document.scenes[0]!.nodes.length).toBeGreaterThan(0);

    const compiled = compileDocument(outcome.output.document, generalCompileSettings());
    expect(compiled.issues.filter((issue) => issue.severity === "error")).toEqual([]);
    expect(compiled.ok).toBe(true);
    const playable = JSON.parse(compiled.playable) as { duration: number; timeline: unknown[]; scene: { root: unknown } };
    expect(playable.duration).toBeGreaterThan(0);
    expect(playable.timeline.length).toBeGreaterThan(0);
    expect(playable.scene.root).toBeDefined();
  });
});
