import { describe, expect, it } from "vitest";
import type { ContentModel, SourceBundle } from "@aniany/contracts";
import { defineCompositionStage, defineDirectionStage, defineFigurePlanStage } from "@aniany/authoring";
import { mechanicsDomainPack, mechanicsDirectionPolicy } from "@aniany/domains";
import { goldenCases } from "./fixtures/golden";
import { ScriptedChatModel } from "@aniany/models";
import { mechanicsCapabilities, mechanicsCatalog, mechanicsComponents, mechanicsPortResolver } from "@aniany/domains/profiles";
import { MECHANICS_EXAMPLE_PLAN, MECHANICS_INSTRUCTIONS } from "@aniany/domains/profiles";

const source: SourceBundle = {
  id: "src-mechanics",
  request: { question: "画出静止在水平地面上的物块的受力示意图", language: "zh" },
  assets: [],
  readings: [],
  diagnostics: [],
};

const contentModel: ContentModel = {
  ...goldenCases[0]!.contentModel,
  id: "cm-mechanics",
  kind: "narrative",
  steps: [{ id: "s1", kind: "reason", description: "物块受重力、支持力与摩擦力" }],
};

describe("力学整链：figure-plan → direction → composition", () => {
  it("力学 DomainPack 产出受力图", async () => {
    const figurePlan = defineFigurePlanStage({
      model: new ScriptedChatModel("t", () => MECHANICS_EXAMPLE_PLAN),
      domain: "mechanics",
      extraInstructions: MECHANICS_INSTRUCTIONS,
      portResolver: mechanicsPortResolver,
    });
    const planned = await figurePlan.execute(undefined as never, { source, contentModel });
    if (planned.status !== "succeeded") throw new Error("figure-plan 失败");
    expect(planned.output.plans).toHaveLength(1);

    const direction = defineDirectionStage({
      capabilitySnapshot: mechanicsCapabilities(),
      directionPolicy: mechanicsDirectionPolicy,
    });
    const directed = await direction.execute(undefined as never, {
      contentModel,
      capability: mechanicsCapabilities(),
      frame: contentModel.frame,
      policy: mechanicsDirectionPolicy,
    });
    if (directed.status !== "succeeded") throw new Error("direction 失败");

    const composition = defineCompositionStage({
      components: mechanicsComponents(),
      visualCatalog: mechanicsCatalog(),
      layoutPolicy: mechanicsDomainPack.composition.layout,
      composeProps: mechanicsDomainPack.composition.composeProps,
    });
    const represented = await composition.execute(undefined as never, {
      directionPlan: directed.output,
      contentModel,
      components: mechanicsComponents(),
      patterns: [],
      figurePlans: planned.output,
    });
    if (represented.status !== "succeeded") throw new Error("composition 失败");
    const node = represented.output.document.scenes[0]!.nodes.find((item) => item.componentType === "diagram")!;
    expect(node).toBeDefined();
    const symbols = (node.props as { symbols: Array<{ ref: string; rotate?: number }> }).symbols;
    expect(symbols.filter((symbol) => symbol.ref === "forceArrow").map((symbol) => symbol.rotate)).toEqual([90, 270, 180]);
  });
});
