import { describe, expect, it } from "vitest";
import type { ContentModel } from "@aniany/contracts";
import type { ChatModel } from "@aniany/models";
import { goldenCases } from "../../../tests/fixtures/golden";
import { defineScenarioStage, normalizeCanvases, normalizePanels, type ScenarioDraft } from "../src/scenario";

const contentModel: ContentModel = {
  ...goldenCases[0]!.contentModel,
  steps: [
    { id: "step-opt-A", title: "选项 A", verdict: "incorrect", subject: "A", description: "理由 A" },
    { id: "step-conclusion", title: "结论", kind: "conclusion", subject: "B", description: "理由" },
  ],
};

const panel = {
  stepRef: "step-opt-A",
  columns: [{ id: "c1", title: "法院", entities: ["court", "ghost"] }],
  entities: [
    { id: "court", kind: "institution" as const, label: "中院" },
    { id: "panel7", kind: "group" as const, label: "七人合议庭", members: ["neutral" as const, "primary" as const] },
  ],
  tags: [{ id: "only1", entity: "panel7", text: "只用于一审", tone: "error" as const }],
  relations: [
    { id: "to7", from: "court", to: "panel7", label: "组成？", blocked: true },
    { id: "bad", from: "court", to: "nobody" },
  ],
  marks: [{ id: "x", entity: "panel7", kind: "cross" as const }],
  reveal: [["to7"], ["missing", "x"]],
};

function scripted(output: unknown): ChatModel {
  return { id: "m", model: "m", promptVersion: "1", generate: async () => ({ text: JSON.stringify(output), parsed: output, model: "m" }) };
}

describe("scenario 阶段：情景面板", () => {
  it("规范化丢弃坏面板并补齐元素", () => {
    const draft: ScenarioDraft = { panels: [panel, { ...panel, stepRef: "step-nope" }] };
    const { panels, diagnostics } = normalizePanels(draft, new Set(["step-opt-A", "step-conclusion"]));
    expect(panels.map((p) => p.stepRef)).toEqual(["step-opt-A"]);
    const p = panels[0]!;
    expect(p.visual.relations!.map((r) => r.id)).toEqual(["to7"]);
    expect(p.visual.columns[0]!.entities).toEqual(["court", "panel7"]);
    expect(p.reveal).toEqual([["court", "panel7", "to7"], ["x", "only1"]]);
    expect(diagnostics.some((d) => d.code === "SCENARIO_STEP_UNKNOWN")).toBe(true);
  });

  it("模型输出 → bundle（面板按步骤）", async () => {
    const stage = defineScenarioStage({ model: scripted({ panels: [panel] }) });
    const out = await stage.execute(undefined as never, { contentModel });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(out.output.panels.map((p) => p.stepRef)).toEqual(["step-opt-A"]);
  });

  it("计算类开启策略时跳过情景", async () => {
    const computed: ContentModel = { ...contentModel, kind: "computed" };
    const out = await defineScenarioStage({ model: scripted({ panels: [panel] }), skipComputed: true }).execute(undefined as never, { contentModel: computed });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(out.output.panels).toEqual([]);
    expect(out.output.diagnostics?.[0]?.code).toBe("SCENARIO_SKIPPED");
  });

  it("带公式的步骤不画情景面板", async () => {
    const withFormula: ContentModel = { ...contentModel, steps: [...contentModel.steps!, { id: "step-d1", description: "推导", formula: "x=1" }] };
    let sentSteps: string[] = [];
    const recorder: ChatModel = {
      id: "m",
      model: "m",
      promptVersion: "1",
      generate: async (request) => {
        sentSteps = (JSON.parse(request.user) as { steps: Array<{ id: string }> }).steps.map((s) => s.id);
        const output = { panels: [panel, { ...panel, stepRef: "step-d1" }] };
        return { text: JSON.stringify(output), parsed: output, model: "m" };
      },
    };
    const out = await defineScenarioStage({ model: recorder }).execute(undefined as never, { contentModel: withFormula });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(sentSteps).not.toContain("step-d1");
    expect(out.output.panels.map((p) => p.stepRef)).toEqual(["step-opt-A"]);

    const onlyFormula: ContentModel = { ...contentModel, steps: [{ id: "step-d1", description: "推导", formula: "x=1" }] };
    const skipped = await defineScenarioStage({ model: recorder }).execute(undefined as never, { contentModel: onlyFormula });
    if (skipped.status !== "succeeded") throw new Error("应成功");
    expect(skipped.output.diagnostics![0]!.code).toBe("SCENARIO_SKIPPED");
  });

  it("模型失败退空 bundle，不失败", async () => {
    const none = await defineScenarioStage().execute(undefined as never, { contentModel });
    const failing: ChatModel = { id: "m", model: "m", promptVersion: "1", generate: async () => { throw new Error("网络错误"); } };
    const failed = await defineScenarioStage({ model: failing }).execute(undefined as never, { contentModel });
    for (const out of [none, failed]) {
      expect(out.status).toBe("succeeded");
      if (out.status === "succeeded") expect(out.output.panels).toEqual([]);
    }
    if (failed.status === "succeeded") expect(failed.output.diagnostics![0]!.code).toBe("SCENARIO_MODEL_FAILED");
  });
});

describe("情景画布：跨步骤稳定", () => {
  const canvasDraft = {
    canvases: [
      {
        id: "cv-1",
        steps: [
          { stepRef: "step-opt-A", reveal: [["court"]] },
          { stepRef: "step-conclusion", reveal: [["panel7", "to7"]] },
        ],
        columns: [{ id: "c1", title: "法院", entities: ["court"] }, { id: "c2", title: "合议庭", entities: ["panel7"] }],
        entities: [
          { id: "court", kind: "institution" as const, label: "中院" },
          { id: "panel7", kind: "group" as const, label: "七人合议庭" },
        ],
        relations: [{ id: "to7", from: "court", to: "panel7", label: "组成" }],
      },
    ],
  };

  it("规范化保留元素与累计步骤", () => {
    const { canvases } = normalizeCanvases(canvasDraft as never, new Set(["step-opt-A", "step-conclusion"]));
    expect(canvases).toHaveLength(1);
    expect(canvases[0]!.steps.map((step) => step.stepRef)).toEqual(["step-opt-A", "step-conclusion"]);
    expect(canvases[0]!.visual.relations?.map((relation) => relation.id)).toEqual(["to7"]);
  });

  it("第二次调用生成画布", async () => {
    let calls = 0;
    const model: ChatModel = {
      id: "m",
      model: "m",
      promptVersion: "1",
      generate: async () => {
        calls += 1;
        const output = calls === 1 ? { panels: [panel, { ...panel, stepRef: "step-conclusion" }] } : canvasDraft;
        return { text: JSON.stringify(output), parsed: output, model: "m" };
      },
    };
    const out = await defineScenarioStage({ model }).execute(undefined as never, { contentModel });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(out.output.canvases).toHaveLength(1);
    expect(out.output.canvases![0]!.steps).toHaveLength(2);
  });
});

describe("情景面板：勾叉与步骤结论一致", () => {
  const steps = new Set(["step-opt-A"]);
  const draftWith = (marks: Array<{ id: string; entity: string; kind: "cross" | "tick" }>): ScenarioDraft => ({ panels: [{ ...panel, marks }] });

  it("判为正确的步骤只有叉：去掉勾叉、保留画面，并记警告", () => {
    const { panels, diagnostics } = normalizePanels(draftWith([{ id: "x", entity: "panel7", kind: "cross" }]), steps, new Map([["step-opt-A", "correct"]]));
    expect(panels[0]!.visual.marks).toBeUndefined();
    expect(panels[0]!.visual.entities.length).toBeGreaterThan(0);
    expect(diagnostics.filter((d) => d.code === "SCENARIO_MARK_CONFLICT").map((d) => d.severity)).toEqual(["warning"]);
  });

  it("与结论一致、或同时画了对比的勾叉：保留", () => {
    const incorrect = normalizePanels(draftWith([{ id: "x", entity: "panel7", kind: "cross" }]), steps, new Map([["step-opt-A", "incorrect"]]));
    expect(incorrect.panels[0]!.visual.marks).toHaveLength(1);
    const contrast = normalizePanels(
      draftWith([{ id: "x", entity: "panel7", kind: "cross" }, { id: "ok", entity: "panel7", kind: "tick" }]),
      steps,
      new Map([["step-opt-A", "correct"]])
    );
    expect(contrast.panels[0]!.visual.marks).toHaveLength(2);
    expect([...incorrect.diagnostics, ...contrast.diagnostics].some((d) => d.code === "SCENARIO_MARK_CONFLICT")).toBe(false);
  });

  it("没有结论性质的步骤（如情节说明）不检查", () => {
    const { diagnostics } = normalizePanels(draftWith([{ id: "x", entity: "panel7", kind: "cross" }]), steps);
    expect(diagnostics.some((d) => d.code === "SCENARIO_MARK_CONFLICT")).toBe(false);
  });
});
