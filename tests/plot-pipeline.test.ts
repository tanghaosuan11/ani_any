import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ComponentSnapshot, ContentModel, VisualCatalog } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { defineCompositionStage, defineDirectionStage } from "@aniany/authoring";
import { plotRecipe } from "@aniany/components";
import { generalDomainPack } from "@aniany/domains";
import { goldenCases } from "./fixtures/golden";

function descriptor(id: string, summary: string) {
  return { id, kind: "visual" as const, version: "1", summary, supports: [], refs: [], constraints: {}, platforms: ["web"] };
}

const capabilitySnapshot: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap-plot",
  targetProfile: "web",
  visual: [descriptor("visual.text", "文本"), descriptor("visual.steps", "要点"), descriptor("visual.plot", "数轴")],
  interaction: [],
  contentHash: "cap-plot",
};

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-plot",
  targetProfile: "web",
  components: [
    textRecipe("text", { implements: ["visual.text"] }),
    textRecipe("steps", { implements: ["visual.steps"] }),
    plotRecipe("plot"),
  ],
  contentHash: "cs-plot",
};

const catalog: VisualCatalog = {
  entries: [
    { capability: "visual.text", slot: "beat.primary" },
    { capability: "visual.steps", slot: "beat.primary" },
    { capability: "visual.plot", slot: "beat.primary", source: "engine" },
  ],
};

const contentModel: ContentModel = {
  ...goldenCases[0]!.contentModel,
  id: "cm-plot",
  kind: "narrative",
  steps: [{ id: "s1", kind: "derivation", description: "解集是大于 2 的数" }],
  plots: [
    {
      kind: "numberline",
      id: "p1",
      stepRef: "s1",
      label: "x > 2",
      min: -1,
      max: 5,
      intervals: [{ from: 2, fromClosed: false }],
    },
  ],
};

describe("坐标图：事实 → 导演能力 → composition 组件", () => {
  it("有坐标事实时选 visual.plot", async () => {
    const directionPolicy = { id: "test.direction", version: "1", visualCapabilities: ["visual.steps"] };
    const direction = defineDirectionStage({ capabilitySnapshot, directionPolicy });
    const directed = await direction.execute(undefined as never, {
      contentModel,
      capability: capabilitySnapshot,
      frame: contentModel.frame,
      policy: directionPolicy,
    });
    expect(directed.status).toBe("succeeded");
    if (directed.status !== "succeeded") return;
    const beat = directed.output.scenes.flatMap((scene) => scene.beats).find((item) => item.contentStepRef === "s1")!;
    expect(beat.visual.requiredCapabilities).toEqual(["visual.plot"]);

    const composition = defineCompositionStage({
      components,
      visualCatalog: catalog,
      composeProps: generalDomainPack.composition.composeProps,
    });
    const represented = await composition.execute(undefined as never, {
      directionPlan: directed.output,
      contentModel,
      components,
      patterns: [],
    });
    expect(represented.status).toBe("succeeded");
    if (represented.status !== "succeeded") return;
    const node = represented.output.document.scenes[0]!.nodes.find((item) => item.beatId === beat.id)!;
    expect(node.componentType).toBe("plot");
    expect(node.props).toMatchObject({ kind: "numberline", label: "x > 2", stepRef: "s1" });
  });
});
