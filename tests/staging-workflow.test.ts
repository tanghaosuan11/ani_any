import { describe, expect, it } from "vitest";
import { ScriptedChatModel } from "@aniany/models";
import { createAuthoringWorkflow } from "@aniany/workflow";
import { generalCapabilities, generalCatalog, generalComponents, generalCompileSettings } from "@aniany/domains/profiles";
import { buildWorkflow, profileFor } from "../scripts/lib/profiles";
import { withoutDeferred } from "../scripts/lib/progressive";

const chat = new ScriptedChatModel("m", () => ({}));

function build(stagingMode?: "legacy" | "scene-staging", withCatalog = true, flowModel = false) {
  return createAuthoringWorkflow({
    chat,
    components: generalComponents,
    capabilitySnapshot: generalCapabilities,
    ...(withCatalog ? { visualCatalog: generalCatalog } : {}),
    compileSettings: generalCompileSettings(),
    stagingMode: stagingMode ?? "legacy",
    ...(flowModel ? { flowModel: chat } : {}),
  });
}

describe("Scene Staging workflow 装配", () => {
  it("scene-staging 用 lesson-script + staging + compile", () => {
    const { workflow } = build("scene-staging");
    expect(workflow.id).toBe("authoring+scene-staging");
    expect(workflow.stages.map((stage) => stage.id)).toEqual([
      "source",
      "knowledge",
      "derivation",
      "content-model",
      "lesson-script",
      "staging",
      "compile",
      "coverage",
      "verification",
    ]);
    expect(workflow.stages.find((stage) => stage.id === "compile")?.dependencies[0]?.stageId).toBe("staging");
  });

  it("createAuthoringWorkflow 默认 scene-staging", () => {
    const { workflow } = createAuthoringWorkflow({
      chat,
      components: generalComponents,
      capabilitySnapshot: generalCapabilities,
      visualCatalog: generalCatalog,
      compileSettings: generalCompileSettings(),
    });
    expect(workflow.id).toBe("authoring+scene-staging");
  });

  it("legacy 保持 direction + composition", () => {
    const { workflow } = build();
    expect(workflow.id).toBe("authoring");
    const ids = workflow.stages.map((stage) => stage.id);
    expect(ids).toContain("direction");
    expect(ids).toContain("composition");
    expect(ids).toContain("coverage");
    expect(ids).toContain("verification");
    expect(ids).not.toContain("lesson-script");
    expect(ids).not.toContain("staging");
  });

  it("scene-staging 有 flowModel 时装配 flow-material", () => {
    const { workflow } = build("scene-staging", true, true);
    const ids = workflow.stages.map((stage) => stage.id);
    expect(ids).toEqual([
      "source",
      "knowledge",
      "derivation",
      "content-model",
      "lesson-script",
      "flow-plan",
      "flow-material",
      "staging",
      "compile",
      "coverage",
      "verification",
    ]);
    expect(workflow.stages.find((stage) => stage.id === "staging")?.dependencies).toContainEqual({
      stageId: "flow-material",
      artifactKind: "flow-material",
      schemaVersion: "flow-plan/2",
      optional: true,
    });
  });

  it("scene-staging 有 scenarioModel 时装配 scenario-material", () => {
    const { workflow } = createAuthoringWorkflow({
      chat,
      components: generalComponents,
      capabilitySnapshot: generalCapabilities,
      visualCatalog: generalCatalog,
      compileSettings: generalCompileSettings(),
      stagingMode: "scene-staging",
      scenarioModel: chat,
    });
    const ids = workflow.stages.map((stage) => stage.id);
    expect(ids).toEqual([
      "source",
      "knowledge",
      "derivation",
      "content-model",
      "lesson-script",
      "scenario",
      "scenario-material",
      "staging",
      "compile",
      "coverage",
      "verification",
    ]);
    expect(workflow.stages.find((stage) => stage.id === "staging")?.dependencies).toContainEqual({
      stageId: "scenario-material",
      artifactKind: "scenario-material",
      schemaVersion: "scenario-bundle/2",
      optional: true,
    });
  });

  it("scene-staging 有 figureModel 时装配 figure-material", () => {
    const { workflow } = createAuthoringWorkflow({
      chat,
      components: generalComponents,
      capabilitySnapshot: generalCapabilities,
      visualCatalog: generalCatalog,
      compileSettings: generalCompileSettings(),
      stagingMode: "scene-staging",
      figureModel: chat,
    });
    expect(workflow.stages.map((stage) => stage.id)).toEqual([
      "source",
      "knowledge",
      "derivation",
      "content-model",
      "lesson-script",
      "figure-plan",
      "figure-material",
      "staging",
      "compile",
      "coverage",
      "verification",
    ]);
    expect(workflow.stages.find((stage) => stage.id === "staging")?.dependencies).toContainEqual({
      stageId: "figure-material",
      artifactKind: "figure-material",
      schemaVersion: "figure-plan-bundle/2",
      optional: true,
    });
  });

  it("延后 flow-plan 时移除 flow-material", () => {
    const { workflow } = build("scene-staging", true, true);
    const trimmed = withoutDeferred(workflow, new Set(["flow-plan"]));
    const ids = trimmed.stages.map((stage) => stage.id);
    expect(ids).not.toContain("flow-plan");
    expect(ids).not.toContain("flow-material");
    expect(ids).toContain("staging");
  });

  it("scene-staging 缺少 visualCatalog 时拒绝装配", () => {
    expect(() => build("scene-staging", false)).toThrow("scene-staging 需要 visualCatalog");
  });

  it("buildWorkflow 透传 stagingMode", () => {
    const workflow = buildWorkflow(profileFor("general"), { chat }, { stagingMode: "scene-staging" });
    expect(workflow.id).toBe("authoring+scene-staging");
    expect(workflow.stages.map((stage) => stage.id)).toContain("staging");
  });
});
