import { describe, expect, it } from "vitest";
import type { BeatPlan, DirectionPlan, FlowChart, PlayableDocument } from "@aniany/contracts";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "@aniany/engine";
import { defineCompositionStage } from "@aniany/authoring";
import { goldenCases } from "./fixtures/golden";
import { makeGeneralComponents } from "@aniany/domains/profiles";

const beat = (id: string, step: string, text: string, formula?: string): BeatPlan => ({
  id,
  contentStepRef: step,
  semanticRefs: [],
  ...(formula ? { formula } : {}),
  visual: { requiredCapabilities: [formula ? "visual.equation.transform" : "visual.text"], preferredCapabilities: [], emphasisRefs: [] },
  narration: { text, sentences: [text], claimRefs: [], semanticRefs: [] },
  interactionIntents: [],
});

const plan: DirectionPlan = {
  schemaVersion: "direction-plan/1",
  id: "dp",
  contentModelRef: "cm",
  scenes: [
    {
      id: "s-sol",
      role: "develop",
      beats: [
        beat("b1", "d1", "先确定初速度和加速度。"),
        beat("b2", "d2", "停车时间等于初速度除以加速度大小，是五秒。", "t=5"),
        beat("b3", "d3", "六秒比五秒长，后一秒车不动，只算前五秒。", "x=50"),
      ],
    },
  ],
  diagnostics: [],
};

const chart: FlowChart = {
  nodes: [
    { id: "g", kind: "given", text: "初速度 20 m/s，加速度大小 4 m/s²", stepRef: "d1" },
    { id: "t", kind: "step", text: "停车时间 t = 20/4 = 5 s", stepRef: "d2" },
    { id: "q", kind: "decision", text: "6 s 比 5 s 长吗？", stepRef: "d3" },
    { id: "w", kind: "wrong", text: "直接代入 t = 6 s 得 48 m", stepRef: "d3" },
    { id: "r", kind: "result", text: "只算前 5 s：x = 50 m", stepRef: "d3" },
  ],
  edges: [
    { id: "e1", from: "g", to: "t", label: "车什么时候停？" },
    { id: "e2", from: "t", to: "q", label: "和 6 s 比" },
    { id: "e3", from: "q", to: "w", label: "直接套公式" },
    { id: "e4", from: "q", to: "r", label: "是：后 1 s 不动" },
  ],
};

describe("解题流程图端到端（composition → compile）", () => {
  it("节点逐组长出，边在两端后画出", async () => {
    const components = makeGeneralComponents();
    const contentModel = {
      ...goldenCases[0]!.contentModel,
      steps: [
        { id: "d1", kind: "derivation" as const, description: "已知" },
        { id: "d2", kind: "derivation" as const, description: "停车时间", formula: "t=5" },
        { id: "d3", kind: "derivation" as const, description: "比较", formula: "x=50" },
      ],
    };
    const out = await defineCompositionStage({ components }).execute(undefined as never, {
      directionPlan: plan,
      contentModel,
      components,
      patterns: [],
      flowPlan: { schemaVersion: "flow-plan/1", id: "fp", chart },
    });
    if (out.status !== "succeeded") throw new Error("组合失败");
    const compiled = compileDocument(out.output.document, {
      themePreset: "classroom",
      measurerProfile: FONT_METRICS_PROFILE,
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
      viewport: { width: 1920, height: 1080 },
    });
    expect(compiled.issues.filter((i) => i.severity === "error")).toEqual([]);
    const playable = JSON.parse(compiled.playable) as PlayableDocument;
    const showAt = (part: string) => (playable.timeline.find((e) => e.kind === "show" && e.nodeId === `s-sol:flow-s-sol#${part}`) as { at: number } | undefined)?.at;
    const order = ["n-g", "n-t", "n-q", "n-w", "n-r"].map(showAt);
    expect(order.every((at) => at !== undefined)).toBe(true);
    expect([...order].sort((a, b) => a! - b!)).toEqual(order);
    expect(showAt("a-e1")!).toBeGreaterThanOrEqual(showAt("n-t")!);
    expect(showAt("a-e3")!).toBeGreaterThanOrEqual(showAt("n-w")!);
    expect(showAt("x-w")!).toBeGreaterThanOrEqual(showAt("n-w")!);
    // 流程图在侧栏，推导板书照常（公式不因流程图而不上屏）；侧栏与板书互不重叠。
    const scene = out.output.document.scenes[0]!;
    expect(scene.nodes.find((n) => n.componentType === "flowchart")!.layoutIntent).toEqual({ region: "aside" });
    expect(scene.nodes.filter((n) => n.componentType === "equation")).toHaveLength(2);
  });
});
