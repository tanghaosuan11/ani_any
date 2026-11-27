import { describe, expect, it } from "vitest";
import type { ContentModel, DirectionPlan, FigurePlan, FigurePlanBundle } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { defineCompositionStage } from "@aniany/authoring";
import { circuitDiagramRecipe } from "@aniany/components";
import { circuitDomainComposer } from "@aniany/domains";

const plan: FigurePlan = {
  schemaVersion: "figure-plan/1",
  domain: "circuit",
  archetype: "schematic",
  entities: [
    { id: "b1", role: "battery", symbol: "battery" },
    { id: "r1", role: "resistor", symbol: "resistor" },
    { id: "l1", role: "lamp", symbol: "lamp" },
  ],
  relations: [
    { id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" },
    { id: "w2", from: { entity: "r1", port: "b" }, to: { entity: "l1", port: "b" }, kind: "wire" },
    { id: "w3", from: { entity: "l1", port: "a" }, to: { entity: "b1", port: "a" }, kind: "wire" },
  ],
};

const figurePlans: FigurePlanBundle = {
  schemaVersion: "figure-plan-bundle/1",
  id: "fp",
  domain: "circuit",
  plans: [{ plan }],
};

const directionPlan: DirectionPlan = {
  schemaVersion: "direction-plan/1",
  id: "dp",
  contentModelRef: "cm",
  scenes: [
    {
      id: "s1",
      role: "develop",
      beats: [
        {
          id: "b1",
          contentStepRef: "s1",
          semanticRefs: [],
          visual: { requiredCapabilities: ["visual.diagram.circuit"], preferredCapabilities: [], emphasisRefs: [] },
          narration: { text: "电路示意图", sentences: ["电路示意图"], claimRefs: [], semanticRefs: [] },
          interactionIntents: [],
        },
        {
          id: "b2",
          contentStepRef: "s1",
          semanticRefs: [],
          visual: { requiredCapabilities: ["visual.diagram.circuit"], preferredCapabilities: [], emphasisRefs: [] },
          narration: { text: "继续看电路", sentences: ["继续看电路"], claimRefs: [], semanticRefs: [] },
          interactionIntents: [],
        },
      ],
    },
  ],
  diagnostics: [],
};

const contentModel: ContentModel = {
  schemaVersion: "content-model/1",
  id: "cm",
  kind: "procedural",
  frame: {
    intent: "explain",
    domainPackId: "circuit",
    contentKind: "procedural",
    audience: { language: "zh" },
    depth: "standard",
    requiredCapabilities: ["visual.diagram.circuit"],
  },
  sourceRefs: [],
  entities: [],
  claims: [],
  relations: [],
  assumptions: [],
  uncertainties: [],
};

const components = {
  schemaVersion: "component-snapshot/1" as const,
  id: "cs",
  targetProfile: "web",
  components: [textRecipe("text", { implements: ["visual.text"] }), circuitDiagramRecipe()],
  contentHash: "cs",
};

describe("composition + figure-plan bundle", () => {
  it("计划经 composeProps 转 props", async () => {
    const stage = defineCompositionStage({
      components,
      composeProps: circuitDomainComposer.composeProps,
    });
    const out = await stage.execute(undefined as never, {
      directionPlan,
      contentModel,
      components,
      patterns: [],
      figurePlans,
    });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    const node = out.output.document.scenes[0]!.nodes[0]!;
    expect(node.componentType).toBe("diagram");
    expect((node.props as { symbols?: unknown[] }).symbols).toHaveLength(3);
    expect((node.props as { connectors?: unknown[] }).connectors).toHaveLength(3);

    // 一个无 beatId 的整题图只消费一次；后续 diagram beat 只讲旁白（不再垫文字卡）。
    expect(out.output.document.scenes[0]!.nodes).toHaveLength(1);
  });
});
