import { describe, expect, it } from "vitest";
import type { ContentModel, SourceBundle } from "@aniany/contracts";
import { defineCompositionStage, defineDirectionStage, defineFigurePlanStage } from "@aniany/authoring";
import { goldenCases } from "./fixtures/golden";
import { ScriptedChatModel, type ChatRequest } from "@aniany/models";
import { CIRCUIT_EXAMPLE_PLAN } from "@aniany/domains/profiles";
import { MECHANICS_EXAMPLE_PLAN } from "@aniany/domains/profiles";
import { physicsCatalog, physicsCapabilities, physicsComponents, physicsComposeProps, PHYSICS_FIGURE_TASKS } from "@aniany/domains/profiles";
import { profileFor } from "../scripts/lib/profiles";

const source: SourceBundle = {
  id: "src-physics",
  request: { question: "画出斜面上物块的受力示意图，并画出电池、电阻、灯泡串联的电路图", language: "zh" },
  assets: [],
  readings: [],
  diagnostics: [],
};

const contentModel: ContentModel = {
  ...goldenCases[0]!.contentModel,
  id: "cm-physics",
  kind: "narrative",
  steps: [
    { id: "s-circuit", kind: "reason", title: "画电路", description: "电池、电阻、灯泡串联" },
    { id: "s-force", kind: "reason", title: "受力分析", description: "斜面上的物块受重力、支持力、摩擦力" },
  ],
};

function planByDomain(request: ChatRequest) {
  return request.user.includes("Domain: circuit") ? CIRCUIT_EXAMPLE_PLAN : MECHANICS_EXAMPLE_PLAN;
}

describe("物理综合：电路 + 受力同课", () => {
  it("按步骤选能力，两份图计划各落一个组件", async () => {
    const profile = profileFor("physics");
    const direction = defineDirectionStage({
      capabilitySnapshot: physicsCapabilities(),
      directionPolicy: profile.domainPack.direction,
    });
    const directed = await direction.execute(undefined as never, {
      contentModel,
      capability: physicsCapabilities(),
      frame: contentModel.frame,
      policy: profile.domainPack.direction,
    });
    if (directed.status !== "succeeded") throw new Error("direction 失败");
    const byStep = new Map(
      directed.output.scenes.flatMap((scene) => scene.beats).map((beat) => [beat.contentStepRef, beat.visual.requiredCapabilities])
    );
    expect(byStep.get("s-circuit")).toEqual(["visual.diagram.circuit"]);
    expect(byStep.get("s-force")).toEqual(["visual.diagram.mechanics"]);

    const figurePlan = defineFigurePlanStage({
      model: new ScriptedChatModel("t", planByDomain),
      tasks: PHYSICS_FIGURE_TASKS,
    });
    const planned = await figurePlan.execute(undefined as never, { source, contentModel });
    if (planned.status !== "succeeded") throw new Error("figure-plan 失败");
    expect(planned.output.plans.map((entry) => entry.capability)).toEqual([
      "visual.diagram.circuit",
      "visual.diagram.mechanics",
    ]);

    const composition = defineCompositionStage({
      components: physicsComponents(),
      visualCatalog: physicsCatalog(),
      layoutPolicy: profile.domainPack.composition.layout,
      composeProps: physicsComposeProps,
    });
    const represented = await composition.execute(undefined as never, {
      directionPlan: directed.output,
      contentModel,
      components: physicsComponents(),
      patterns: [],
      figurePlans: planned.output,
    });
    if (represented.status !== "succeeded") throw new Error("composition 失败");
    const types = represented.output.document.scenes.flatMap((scene) => scene.nodes.map((node) => node.componentType));
    expect(types).toEqual(expect.arrayContaining(["circuit-diagram", "mechanics-diagram"]));
  });
});
