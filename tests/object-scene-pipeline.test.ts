import { describe, expect, it } from "vitest";
import type { ContentModel, KnowledgePack, SourceBundle } from "@aniany/contracts";
import { defineCompositionStage, defineContentModelStage, direct } from "@aniany/authoring";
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

const legalModel: ContentModel = {
  schemaVersion: "content-model/1",
  id: "cm-legal",
  kind: "narrative",
  frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  sourceRefs: [],
  entities: [
    { id: "contract", label: "合同", description: "双方意思表示一致形成的法律约束。" },
    { id: "rescission", label: "撤销权", description: "当事人请求撤销意思表示的权利。" },
    { id: "period", label: "除斥期间", description: "撤销权必须在该期间内行使。" },
  ],
  claims: [],
  relations: [{ id: "r1", kind: "depends", fromRef: "rescission", toRef: "period" }],
  steps: [
    { id: "step-reason-1", kind: "reason", description: "合同当事人可以在除斥期间内行使撤销权。" },
    { id: "step-conclusion", kind: "conclusion", description: "超过除斥期间，撤销权消灭。" },
  ],
  assumptions: [],
  uncertainties: [],
};

describe("general 物体场景端到端", () => {
  it("UNO 理由拍生成步骤卡片并编译", async () => {
    const content = await defineContentModelStage().execute(undefined as never, { knowledge, source });
    if (content.status !== "succeeded") throw new Error("content-model 失败");
    const direction = direct({
      contentModel: content.output,
      capability: generalProfile.capabilitySnapshot,
      frame: content.output.frame,
      policy: generalProfile.domainPack.direction,
    });
    const reasonBeats = direction.scenes.flatMap((scene) => scene.beats).filter((beat) => beat.contentStepRef.startsWith("step-reason"));
    expect(reasonBeats.length).toBeGreaterThan(0);
    expect(reasonBeats.every((beat) => beat.visual.requiredCapabilities.includes("visual.objects"))).toBe(true);

    const stage = defineCompositionStage({
      components: generalProfile.components,
      layoutPolicy: generalProfile.domainPack.composition.layout,
      composeProps: generalProfile.domainPack.composition.composeProps,
      visualCatalog: generalProfile.visualCatalog,
    });
    const out = await stage.execute(undefined as never, {
      directionPlan: direction,
      contentModel: content.output,
      components: generalProfile.components,
      patterns: [],
    });
    if (out.status !== "succeeded") throw new Error("composition 失败");
    const nodes = out.output.document.scenes.flatMap((scene) => scene.nodes);
    const objects = nodes.filter((node) => node.componentType === "objects");
    expect(objects.length).toBeGreaterThan(0);
    const labels = (objects[0]!.props as { items: Array<{ label: string }> }).items.map((item) => item.label);
    expect(labels).toEqual(["准备", "出牌", "摸牌", "喊 UNO", "胜负"]);
    expect(compileDocument(out.output.document, generalProfile.compileSettings).ok).toBe(true);
  });

  it("法律理由拍用实体卡片", async () => {
    const direction = direct({
      contentModel: legalModel,
      capability: generalProfile.capabilitySnapshot,
      frame: legalModel.frame,
      policy: generalProfile.domainPack.direction,
    });
    const stage = defineCompositionStage({
      components: generalProfile.components,
      layoutPolicy: generalProfile.domainPack.composition.layout,
      composeProps: generalProfile.domainPack.composition.composeProps,
      visualCatalog: generalProfile.visualCatalog,
    });
    const out = await stage.execute(undefined as never, {
      directionPlan: direction,
      contentModel: legalModel,
      components: generalProfile.components,
      patterns: [],
    });
    if (out.status !== "succeeded") throw new Error("composition 失败");
    const objects = out.output.document.scenes.flatMap((scene) => scene.nodes).filter((node) => node.componentType === "objects");
    expect(objects).toHaveLength(1);
    const labels = (objects[0]!.props as { items: Array<{ label: string }> }).items.map((item) => item.label);
    expect(labels).toEqual(["合同", "撤销权", "除斥期间"]);
    expect(compileDocument(out.output.document, generalProfile.compileSettings).ok).toBe(true);
  });
});
