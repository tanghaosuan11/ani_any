import { describe, expect, it } from "vitest";
import type { FlowMaterial } from "@aniany/contracts";
import { compileDocument } from "@aniany/engine";
import { defineStagingStage, planLessonScript, resolveVisualEnvironment } from "@aniany/authoring";
import { generalCapabilities, generalCatalog, generalComponents, generalCompileSettings } from "@aniany/domains/profiles";
import { goldenCases } from "./fixtures/golden";

const flowMaterial: FlowMaterial = {
  schemaVersion: "flow-plan/2",
  id: "fm-test",
  chart: {
    mode: "solve",
    nodes: [
      { id: "g", kind: "given", text: "已知 2x + 3 = 7", stepRef: "step-1" },
      { id: "t", kind: "step", text: "移项得到 2x = 4", stepRef: "step-2" },
      { id: "r", kind: "result", text: "x = 2", stepRef: "step-4" },
    ],
    edges: [
      { id: "e1", from: "g", to: "t", label: "两边减 3" },
      { id: "e2", from: "t", to: "r", label: "两边除以 2" },
    ],
    mainPath: ["g", "t", "r"],
  },
};

describe("流程物料：Lesson Script → Staging → Compile", () => {
  it("编译流程图侧栏", async () => {
    const contentModel = goldenCases[0]!.contentModel;
    const lessonScript = planLessonScript({ contentModel });
    const environment = resolveVisualEnvironment({
      catalog: generalCatalog,
      components: generalComponents,
      capability: generalCapabilities,
    });
    const stage = defineStagingStage({ environment, components: generalComponents, language: "zh" });
    const outcome = await stage.execute(undefined as never, { lessonScript, contentModel, flowMaterial });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;

    const scene = outcome.output.document.scenes[0]!;
    expect(scene.nodes.some((node) => node.componentType === "flowchart")).toBe(true);
    const compiled = compileDocument(outcome.output.document, generalCompileSettings());
    expect(compiled.issues.filter((issue) => issue.severity === "error")).toEqual([]);
    expect(compiled.ok).toBe(true);
  });
});
