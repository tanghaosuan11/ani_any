import { describe, expect, it } from "vitest";
import type { DirectionPlan, KnowledgePack, SourceBundle } from "@aniany/contracts";
import type { ChatModel } from "@aniany/models";
import { defineCompositionStage, defineContentModelStage, defineFlowPlanStage, direct, type FlowDraft } from "@aniany/authoring";
import { generalProfile } from "@aniany/domains/profiles";
import { compileDocument } from "@aniany/engine";

const source = {
  id: "src",
  request: { question: "UNO 怎么玩？", language: "zh" },
  assets: [],
  readings: [],
  diagnostics: [],
} as unknown as SourceBundle;

const knowledge = {
  id: "kp",
  concepts: [
    { id: "n1", term: "UNO 牌组", definition: "四色数字牌与功能牌组成的牌组。" },
    { id: "n2", term: "发牌", definition: "开局每人发 7 张，翻开一张起始牌。" },
    { id: "n3", term: "配对出牌", definition: "出的牌与顶牌颜色相同或数字/符号相同。" },
    { id: "n4", term: "喊 UNO", definition: "只剩一张牌时必须喊 UNO。" },
  ],
  claims: [
    { id: "c1", text: "开局每人发 7 张牌。", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
    { id: "c2", text: "出的牌须与顶牌颜色或数字相同。", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
    { id: "c3", text: "只剩一张牌时要喊 UNO。", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
  ],
  relations: [
    { id: "r1", kind: "sequence", fromRef: "n2", toRef: "n3" },
    { id: "r2", kind: "sequence", fromRef: "n3", toRef: "n4" },
  ],
  uncertainties: [],
  frame: { intent: "how-to", contentKind: "procedural", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  conclusion: {
    answer: "先发牌，再按颜色或数字配对出牌，剩一张时喊 UNO，先出完者获胜。",
    explanation: [
      "准备：一副 UNO 牌，每人发 7 张，翻开一张起始牌。",
      "出牌：出的牌须与顶牌颜色相同或数字/符号相同。",
      "摸牌：没有能出的牌就摸一张。",
      "喊 UNO：只剩一张牌时必须喊。",
      "胜负：先出完手牌者获胜。",
    ],
    explanationClaimRefs: [["c1"], ["c2"], ["c3"], [], []],
    confidence: "high",
  },
  modelProvenance: { provider: "fake", model: "fake", promptVersion: "1" },
} as unknown as KnowledgePack;

const draft: FlowDraft = {
  nodes: [
    { id: "g", kind: "given", text: "一副牌，每人发 7 张", stepRef: "step-reason-1" },
    { id: "p", kind: "step", text: "出与顶牌同色或同数字的牌", stepRef: "step-reason-2" },
    { id: "d", kind: "step", text: "没牌可出就摸一张，能出立即打", stepRef: "step-reason-3" },
    { id: "u", kind: "decision", text: "只剩一张牌时喊 UNO", stepRef: "step-reason-4" },
    { id: "r", kind: "result", text: "先出完手牌者获胜", stepRef: "step-reason-5" },
  ],
  edges: [
    { id: "e1", from: "g", to: "p", label: "发牌完毕" },
    { id: "e2", from: "p", to: "d", label: "无牌可出" },
    { id: "e3", from: "d", to: "u", label: "只剩一张" },
    { id: "e4", from: "u", to: "r", label: "先出完" },
  ],
};

const model: ChatModel = {
  id: "m",
  model: "m",
  promptVersion: "1",
  generate: async () => ({ text: JSON.stringify(draft), parsed: draft, model: "m" }),
};

describe("procedural 流程图端到端", () => {
  async function compose(mutate?: (direction: DirectionPlan) => void) {
    const content = await defineContentModelStage().execute(undefined as never, { knowledge, source });
    if (content.status !== "succeeded") throw new Error("content-model 失败");
    const flow = await defineFlowPlanStage({ model }).execute(undefined as never, { contentModel: content.output });
    if (flow.status !== "succeeded") throw new Error("flow-plan 失败");
    expect(flow.output.chart!.nodes).toHaveLength(5);

    const direction = direct({
      contentModel: content.output,
      capability: generalProfile.capabilitySnapshot,
      frame: content.output.frame,
      policy: generalProfile.domainPack.direction,
    });
    mutate?.(direction);
    const stage = defineCompositionStage({
      components: generalProfile.components,
      layoutPolicy: generalProfile.domainPack.composition.layout,
      composeProps: generalProfile.domainPack.composition.composeProps,
      visualCatalog: generalProfile.visualCatalog,
    });
    const scenarios = {
      schemaVersion: "scenario-bundle/1" as const,
      id: "sb",
      panels: [{ stepRef: "step-reason-1", visual: { columns: [{ id: "c1", entities: ["n1"] }], entities: [{ id: "n1", kind: "group" as const, label: "UNO 牌组" }] }, reveal: [["n1"]] }],
    };
    const out = await stage.execute(undefined as never, {
      directionPlan: direction,
      contentModel: content.output,
      components: generalProfile.components,
      patterns: [],
      flowPlan: flow.output,
      scenarios,
    });
    if (out.status !== "succeeded") throw new Error("composition 失败");
    return out.output;
  }

  it("UNO 生成步骤卡与流程图侧栏", async () => {
    const output = await compose();
    const document = output.document;
    const scene = document.scenes.find((candidate) => candidate.id === "scene-2")!;
    expect(scene.layout.template).toBe("board");
    expect(scene.nodes.map((node) => node.componentType)).toEqual([
      "flowchart",
      "procedure-step",
      "procedure-step",
      "procedure-step",
      "procedure-step",
      "procedure-step",
      "text",
      "scenario",
    ]);
    expect(scene.nodes[0]!.layoutIntent?.region).toBe("aside");
    expect(scene.nodes[0]!.props).toMatchObject({ compact: true, mode: "procedure" });
    expect(scene.nodes[1]!.props).toMatchObject({ kind: "given", index: 1, total: 5, mode: "procedure" });
    expect(scene.nodes[2]!.props).toMatchObject({ kind: "step", index: 2, total: 5 });
    expect(scene.nodes.at(-1)!.layoutIntent).toMatchObject({ region: "overlay", overlaySlot: "bottom-left", overlayScale: 0.7, overlayDim: false });
    expect(output.compositionReport.selectionNotes).toEqual(
      expect.arrayContaining(["scene-2：步骤卡 5 张，详情 0 张", "scene-2：情景浮层 1 个（左下角）"])
    );
    expect(compileDocument(document, generalProfile.compileSettings).ok).toBe(true);
  });

  it("流程课可叠加配对交互", async () => {
    const output = await compose((direction) => {
      const scene = direction.scenes.find((candidate) => candidate.id === "scene-2")!;
      const beat = scene.beats.at(-1)!;
      beat.interactionIntents.push({
        id: "match-1",
        beatRef: beat.id,
        purpose: "guided-practice",
        learnerAction: "choose",
        targetRefs: [],
        requiredCapabilities: ["interaction.match"],
      });
    });
    const document = output.document;
    const scene = document.scenes.find((candidate) => candidate.id === "scene-2")!;
    expect(scene.nodes.filter((node) => node.componentType === "procedure-step")).toHaveLength(5);
    expect(scene.interactions?.some((interaction) => interaction.kind === "match")).toBe(true);
    expect(compileDocument(document, generalProfile.compileSettings).ok).toBe(true);
  });
});
