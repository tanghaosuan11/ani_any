import { describe, expect, it } from "vitest";
import type { ContentModel } from "@aniany/contracts";
import type { ChatModel } from "@aniany/models";
import { goldenCases } from "../../../tests/fixtures/golden";
import { defineFlowPlanStage, deterministicFlow, flowKind, normalizeFlow, type FlowDraft } from "../src/flow-plan";

const computed: ContentModel = {
  ...goldenCases[0]!.contentModel,
  kind: "computed",
  steps: [
    { id: "s1", kind: "derivation", description: "已知" },
    { id: "s2", kind: "derivation", description: "求停车时间" },
    { id: "s-end", kind: "conclusion", description: "50 m" },
  ],
};

const draft: FlowDraft = {
  nodes: [
    { id: "t", kind: "step", text: "t停 = 5 s", stepRef: "s2" },
    { id: "g", kind: "given", text: "v0 = 20 m/s", stepRef: "s1" },
    { id: "ghost", kind: "step", text: "不存在的步骤", stepRef: "s9" },
    { id: "g", kind: "step", text: "重名", stepRef: "s1" },
    { id: "x", kind: "result", text: "x = 50 m", stepRef: "s-end" },
  ],
  edges: [
    { id: "e1", from: "g", to: "t", label: " 车什么时候停？ " },
    { id: "e2", from: "t", to: "x" },
    { id: "e3", from: "t", to: "ghost" },
    { id: "e4", from: "g", to: "t" },
  ],
};

function scripted(output: unknown, onCall?: () => void): ChatModel {
  return { id: "m", model: "m", promptVersion: "1", generate: async () => (onCall?.(), { text: JSON.stringify(output), parsed: output, model: "m" }) };
}

describe("flow-plan 阶段：解题流程图", () => {
  it("规范化丢弃坏引用，按步骤重排", () => {
    const { chart, diagnostics } = normalizeFlow(draft, ["s1", "s2", "s-end"]);
    expect(chart!.nodes.map((n) => n.id)).toEqual(["g", "t", "x"]);
    expect(chart!.edges).toEqual([
      { id: "e1", from: "g", to: "t", label: "车什么时候停？" },
      { id: "e2", from: "t", to: "x" },
    ]);
    expect(diagnostics.filter((d) => d.code === "FLOW_FIXED").length).toBeGreaterThanOrEqual(4);
  });

  it("保留已知图标，丢弃未知图标", () => {
    const withIcons: FlowDraft = {
      ...draft,
      nodes: draft.nodes.map((node) => (node.id === "g" ? { ...node, icon: "start" } : node.id === "t" ? { ...node, icon: "no-such" } : node)),
    };
    const result = normalizeFlow(withIcons, ["s1", "s2", "s-end"]);
    expect(result.chart!.nodes[0]!.icon).toBe("start");
    expect(result.chart!.nodes.find((node) => node.id === "t")!.icon).toBeUndefined();
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === "FLOW_FIXED" && diagnostic.message.includes("图标"))).toBe(true);
  });

  it("主线节点太少或太多：不出图（由推导板书呈现）", () => {
    const many: FlowDraft = { nodes: Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, kind: "step" as const, text: `第 ${i} 步`, stepRef: "s1" })), edges: [] };
    const result = normalizeFlow(many, ["s1"]);
    expect(result.chart).toBeUndefined();
    expect(result.diagnostics.some((d) => d.code === "FLOW_UNFIT")).toBe(true);
    // 错误思路不算主线。
    const withWrong: FlowDraft = {
      nodes: [...many.nodes.slice(0, 7), { id: "w", kind: "wrong", text: "错误做法", detail: "错在忽略了停车条件", stepRef: "s1" }],
      edges: [],
    };
    expect(normalizeFlow(withWrong, ["s1"]).chart?.nodes).toHaveLength(8);
  });

  it("错误节点没有错因时丢弃并记诊断", () => {
    const wrong: FlowDraft = {
      nodes: [
        { id: "g", kind: "given", text: "已知", stepRef: "s1" },
        { id: "x", kind: "result", text: "结论", stepRef: "s2" },
        { id: "w", kind: "wrong", text: "错误做法", stepRef: "s1" },
      ],
      edges: [{ id: "e1", from: "g", to: "x" }],
    };
    const result = normalizeFlow(wrong, ["s1", "s2"]);
    expect(result.chart?.nodes.map((node) => node.id)).toEqual(["g", "x"]);
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain("FLOW_WRONG_NO_REASON");
  });

  it("保留节点 detail", () => {
    const withDetail: FlowDraft = {
      nodes: [
        { id: "g", kind: "given", text: "已知", detail: "题目给出的条件", stepRef: "s1" },
        { id: "x", kind: "result", text: "结论", stepRef: "s2" },
      ],
      edges: [{ id: "e1", from: "g", to: "x" }],
    };
    expect(normalizeFlow(withDetail, ["s1", "s2"]).chart?.nodes[0]).toMatchObject({ detail: "题目给出的条件" });
  });

  it("无推导 / 计算直接跳过", async () => {
    let called = 0;
    const model = scripted(draft, () => called++);
    const narrative: ContentModel = { ...computed, kind: "narrative", steps: [{ id: "s1", kind: "reason", description: "理由" }] };
    const skipped = await defineFlowPlanStage({ model }).execute(undefined as never, { contentModel: narrative });
    if (skipped.status !== "succeeded") throw new Error("应成功");
    expect(called).toBe(0);
    expect(skipped.output.chart).toBeUndefined();
    expect(skipped.output.diagnostics![0]!.code).toBe("FLOW_SKIPPED");

    const out = await defineFlowPlanStage({ model }).execute(undefined as never, { contentModel: computed });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(called).toBe(1);
    expect(out.output.chart!.nodes.map((n) => n.id)).toEqual(["g", "t", "x"]);
  });

  it("procedural 理由步骤生成操作流程图", async () => {
    let system = "";
    const model: ChatModel = {
      id: "m",
      model: "m",
      promptVersion: "1",
      generate: async (request) => {
        system = request.system ?? "";
        return { text: JSON.stringify(draft), parsed: draft, model: "m" };
      },
    };
    const procedure: ContentModel = {
      ...computed,
      kind: "procedural",
      steps: [
        { id: "s1", kind: "reason", description: "准备：一副牌，每人发 7 张。" },
        { id: "s2", kind: "reason", description: "出牌：出的牌与顶牌颜色或数字相同。" },
        { id: "s-end", kind: "conclusion", description: "先出完手牌者获胜。" },
      ],
    };
    expect(flowKind(procedure)).toBe("procedure");
    expect(flowKind({ ...procedure, steps: [{ id: "s1", kind: "reason", description: "准备" }] })).toBeUndefined();
    const out = await defineFlowPlanStage({ model }).execute(undefined as never, { contentModel: procedure });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(system).toContain("操作流程");
    expect(system).toContain("icon（可选）");
    expect(out.output.chart!.nodes.map((n) => n.id)).toEqual(["g", "t", "x"]);
  });

  it("procedural 模型失败时用步骤短名兜底", async () => {
    const procedure: ContentModel = {
      ...computed,
      kind: "procedural",
      steps: [
        { id: "s1", kind: "reason", description: "准备：一副牌，每人发 7 张。" },
        { id: "s2", kind: "reason", description: "出牌：出的牌与顶牌颜色或数字相同。" },
        { id: "s3", kind: "reason", description: "摸牌：没有能出的牌就摸一张。" },
        { id: "s-end", kind: "conclusion", description: "先出完手牌者获胜。" },
      ],
    };
    expect(deterministicFlow(procedure)?.nodes.map((node) => node.text)).toEqual(["准备", "出牌", "摸牌"]);
    const noModel = await defineFlowPlanStage().execute(undefined as never, { contentModel: procedure });
    if (noModel.status !== "succeeded") throw new Error("应成功");
    expect(noModel.output.chart?.nodes.map((node) => node.id)).toEqual(["d1", "d2", "d3"]);
    expect(noModel.output.chart?.nodes.map((node) => node.icon)).toEqual(["prepare", "step", "result"]);
    expect(noModel.output.diagnostics?.map((d) => d.code)).toContain("FLOW_DETERMINISTIC");

    const failing: ChatModel = { id: "m", model: "m", promptVersion: "1", generate: async () => { throw new Error("坏了"); } };
    const failed = await defineFlowPlanStage({ model: failing }).execute(undefined as never, { contentModel: procedure });
    if (failed.status !== "succeeded") throw new Error("应成功");
    expect(failed.output.chart).toBeDefined();
    expect(failed.output.diagnostics?.map((d) => d.code)).toEqual(expect.arrayContaining(["FLOW_MODEL_FAILED", "FLOW_DETERMINISTIC"]));
  });

  it("只有 computed 不画流程图", async () => {
    let called = 0;
    const choice: ContentModel = { ...computed, kind: "computed", steps: [{ id: "a", kind: "assessment", description: "A 正确" }, { id: "c", kind: "conclusion", description: "A" }] };
    const out = await defineFlowPlanStage({ model: scripted(draft, () => called++) }).execute(undefined as never, { contentModel: choice });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(called).toBe(0);
    expect(out.output.diagnostics![0]!.code).toBe("FLOW_SKIPPED");
  });

  it("求解器拆出的公式步骤不画流程图", async () => {
    let called = 0;
    const solved: ContentModel = {
      ...computed,
      steps: [{ id: "s1", kind: "derivation", formula: "2x=4", transform: { from: "2x+3=7", to: "2x=4", terms: [] } as never }],
    };
    const out = await defineFlowPlanStage({ model: scripted(draft, () => called++) }).execute(undefined as never, { contentModel: solved });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(called).toBe(0);
    expect(out.output.diagnostics![0]!.code).toBe("FLOW_SKIPPED");
  });

  it("模型失败退空 bundle，不失败", async () => {
    const none = await defineFlowPlanStage().execute(undefined as never, { contentModel: computed });
    if (none.status !== "succeeded") throw new Error("应成功");
    expect(none.output.chart).toBeUndefined();
    const failing: ChatModel = { id: "m", model: "m", promptVersion: "1", generate: async () => { throw new Error("坏了"); } };
    const failed = await defineFlowPlanStage({ model: failing }).execute(undefined as never, { contentModel: computed });
    if (failed.status !== "succeeded") throw new Error("应成功");
    expect(failed.output.diagnostics![0]!.code).toBe("FLOW_MODEL_FAILED");
  });
});
