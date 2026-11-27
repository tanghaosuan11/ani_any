import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ComponentSnapshot, SourceBundle, VisualCatalog } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import {
  defineCompositionStage,
  defineContentModelStage,
  defineDirectionStage,
  defineKnowledgeStage,
} from "@aniany/authoring";
import { plotRecipe } from "@aniany/components";
import { generalDomainPack } from "@aniany/domains";
import { ScriptedChatModel } from "@aniany/models";
import { segmentSource } from "../packages/authoring/src/segment";

const QUESTION = "解不等式 2x + 1 > 5";

const source: SourceBundle = {
  id: "src-plot",
  request: { question: QUESTION, language: "zh" },
  assets: [],
  readings: [],
  spans: segmentSource(QUESTION, { kind: "question" }),
  diagnostics: [],
};

function descriptor(id: string, summary: string) {
  return { id, kind: "visual" as const, version: "1", summary, supports: [], refs: [], constraints: {}, platforms: ["web"] };
}

const capabilitySnapshot: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap-plot-fact",
  targetProfile: "web",
  visual: [descriptor("visual.text", "文本"), descriptor("visual.steps", "要点"), descriptor("visual.plot", "数轴")],
  interaction: [],
  contentHash: "cap-plot-fact",
};

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-plot-fact",
  targetProfile: "web",
  components: [
    textRecipe("text", { implements: ["visual.text"] }),
    textRecipe("steps", { implements: ["visual.steps"] }),
    plotRecipe("plot"),
  ],
  contentHash: "cs-plot-fact",
};

const catalog: VisualCatalog = {
  entries: [
    { capability: "visual.text", slot: "beat.primary" },
    { capability: "visual.steps", slot: "beat.primary" },
    { capability: "visual.plot", slot: "beat.primary", source: "engine" },
  ],
};

const extraction = {
  concepts: [],
  claims: [],
  relations: [],
  uncertainties: [],
  frame: { intent: "solve", contentKind: "narrative", audience: { language: "zh" }, depth: "standard" },
  conclusion: { answer: "x > 2", explanation: ["移项得 2x > 4", "两边除以 2 得 x > 2"] },
  plots: [{ kind: "numberline", label: "x > 2", variable: "x", intervals: [{ from: 2, fromClosed: false }] }],
};

describe("坐标事实整链：knowledge → content-model → direction → composition", () => {
  it("结论步骤产出 plot 组件", async () => {
    const chat = new ScriptedChatModel("t", () => extraction);
    const extracted = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (extracted.status !== "succeeded") throw new Error("knowledge 失败");

    const modeled = await defineContentModelStage().execute(undefined as never, {
      knowledge: extracted.output,
      source,
    });
    if (modeled.status !== "succeeded") throw new Error("content-model 失败");
    expect(modeled.output.plots?.[0]).toMatchObject({ kind: "numberline", stepRef: "step-conclusion", label: "x > 2" });

    const directionPolicy = { id: "test.direction", version: "1", visualCapabilities: ["visual.steps"] };
    const direction = defineDirectionStage({ capabilitySnapshot, directionPolicy });
    const directed = await direction.execute(undefined as never, {
      contentModel: modeled.output,
      capability: capabilitySnapshot,
      frame: modeled.output.frame,
      policy: directionPolicy,
    });
    if (directed.status !== "succeeded") throw new Error("direction 失败");
    const beat = directed.output.scenes
      .flatMap((scene) => scene.beats)
      .find((item) => item.contentStepRef === "step-conclusion")!;
    expect(beat.visual.requiredCapabilities).toEqual(["visual.plot"]);

    const composition = defineCompositionStage({
      components,
      visualCatalog: catalog,
      composeProps: generalDomainPack.composition.composeProps,
    });
    const represented = await composition.execute(undefined as never, {
      directionPlan: directed.output,
      contentModel: modeled.output,
      components,
      patterns: [],
    });
    if (represented.status !== "succeeded") throw new Error("composition 失败");
    const node = represented.output.document.scenes[0]!.nodes.find((item) => item.beatId === beat.id)!;
    expect(node.componentType).toBe("plot");
    expect(node.props).toMatchObject({ kind: "numberline", label: "x > 2" });
  });
});
